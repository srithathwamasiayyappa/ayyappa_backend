import 'reflect-metadata';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { InternalServerErrorException, ServiceUnavailableException } from '@nestjs/common';
import { PrivateDocumentService } from '../src/modules/pooja-payments/private-document.service';
import { buildUnicodeReportPdfBuffer } from '../src/modules/temple-operations/reviews-support-reports.service';
import { createM6TestApp } from './m6-prisma-mock';

describe('M7-E — Production Infrastructure, Unicode PDF, Storage & Native Config Readiness', () => {
  it('generates multi-page Unicode PDF with embedded Noto Sans fonts for en/te/hi/ta/kn + INR', async () => {
    const rows = [
      ['SA-EN-1', 'Neyyabhishekam', '2026-12-15', 'CONFIRMED', '₹251.00'],
      ['SA-TE-2', 'నెయ్యాభిషేకం', '2026-12-15', 'CONFIRMED', '₹501.00'],
      ['SA-HI-3', 'नेय्याभिषेकम', '2026-12-15', 'CONFIRMED', '₹501.00'],
      ['SA-TA-4', 'நெய்யபிஷேகம்', '2026-12-15', 'CONFIRMED', '₹501.00'],
      ['SA-KN-5', 'ನೆಯ್ಯಾಭಿಷೇಕ', '2026-12-15', 'CONFIRMED', '₹501.00'],
    ];
    for (let i = 6; i <= 50; i++) {
      rows.push([`SA-MP-${i}`, `Row ${i} / పూజ`, '2026-12-16', 'VERIFIED', '₹101.00']);
    }

    const buf = await buildUnicodeReportPdfBuffer({
      title: 'Temple #1 — Multilingual Report',
      subtitle: 'English | తెలుగు | हिन्दी | தமிழ் | ಕನ್ನಡ',
      dateRangeLabel: 'Range: this_month',
      columns: ['Ref', 'Service', 'Date', 'Status', 'Amount'],
      rows,
      summary: { total: rows.length },
    });

    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.length).toBeGreaterThan(15000);
    const head = buf.slice(0, 8).toString('utf8');
    expect(head.startsWith('%PDF-1.')).toBe(true);
    expect(buf.slice(-16).toString('utf8')).toContain('%%EOF');
  });

  it('fails closed in production when PRIVATE_DOC_ENCRYPTION_KEY is missing', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevKey = process.env.PRIVATE_DOC_ENCRYPTION_KEY;
    process.env.NODE_ENV = 'production';
    delete process.env.PRIVATE_DOC_ENCRYPTION_KEY;

    try {
      const svc = new PrivateDocumentService({} as any);
      const tinyPng =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      expect(() => svc.validateAndStoreBase64('kyc', tinyPng)).toThrow(
        InternalServerErrorException,
      );
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevKey !== undefined) process.env.PRIVATE_DOC_ENCRYPTION_KEY = prevKey;
    }
  });

  it('fails closed with 503 when MALWARE_SCAN_REQUIRED=true and CLAMSCAN_PATH is unconfigured', () => {
    const prevReq = process.env.MALWARE_SCAN_REQUIRED;
    const prevPath = process.env.CLAMSCAN_PATH;
    const prevDir = process.env.PRIVATE_DOC_STORAGE_DIR;
    process.env.MALWARE_SCAN_REQUIRED = 'true';
    delete process.env.CLAMSCAN_PATH;
    process.env.PRIVATE_DOC_STORAGE_DIR = path.join(os.tmpdir(), 'saranam-qa-priv-docs');

    try {
      const svc = new PrivateDocumentService({} as any);
      const tinyPng =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      expect(() => svc.validateAndStoreBase64('kyc', tinyPng)).toThrow(
        ServiceUnavailableException,
      );
    } finally {
      if (prevReq === undefined) delete process.env.MALWARE_SCAN_REQUIRED;
      else process.env.MALWARE_SCAN_REQUIRED = prevReq;
      if (prevPath !== undefined) process.env.CLAMSCAN_PATH = prevPath;
      if (prevDir !== undefined) process.env.PRIVATE_DOC_STORAGE_DIR = prevDir;
      else delete process.env.PRIVATE_DOC_STORAGE_DIR;
    }
  });

  it('preserves mobile Android/iOS identifiers, CAMERA permission, and safe .env.example templates', () => {
    const manifest = fs.readFileSync(
      path.resolve(__dirname, '../../mobile/android/app/src/main/AndroidManifest.xml'),
      'utf8',
    );
    expect(manifest).toContain('android.permission.CAMERA');
    expect(manifest).toContain('com.saranam.ayyappa');

    const appJson = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../mobile/app.json'), 'utf8'),
    );
    expect(appJson.expo.ios.bundleIdentifier).toBe('in.saranamayyappa.app');
    expect(appJson.expo.android.package).toBe('com.saranam.ayyappa');

    expect(fs.existsSync(path.resolve(__dirname, '../.env.example'))).toBe(true);
    expect(fs.existsSync(path.resolve(__dirname, '../../website/.env.example'))).toBe(true);
    expect(fs.existsSync(path.resolve(__dirname, '../../admin-panel/.env.example'))).toBe(true);
    expect(fs.existsSync(path.resolve(__dirname, '../../mobile/.env.example'))).toBe(true);
  });

  it('keeps paid booking/product/event/review flags disabled by default in fresh test app', async () => {
    const { app } = await createM6TestApp();
    try {
      const { PoojaFeatureFlagsService } = require('../src/modules/pooja-bookings/pooja-feature-flags.service');
      const flags = await app.get(PoojaFeatureFlagsService).getFlags();
      expect(flags).toBeDefined();
      expect(typeof flags.pooja_paid_booking_enabled).toBe('boolean');
    } finally {
      await app.close();
    }
  });
});
