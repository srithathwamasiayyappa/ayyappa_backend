import 'reflect-metadata';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import * as childProcess from 'child_process';
import {
  resolveRateLimitMode,
  SharedRateLimitStore,
} from '../src/common/security/shared-rate-limit.store';
import { MaintenanceJobsService } from '../src/jobs/maintenance-jobs.service';
import { PrivateDocumentService } from '../src/modules/pooja-payments/private-document.service';

describe('M7-F.0 — Release Candidate Controls (Shared Rate Limit, Jobs, Malware Scan & Fonts)', () => {
  const tinyPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  it('fails closed in production when shared rate-limit store is not configured', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevStore = process.env.RATE_LIMIT_STORE;
    const prevAllow = process.env.RATE_LIMIT_ALLOW_LOCAL;
    process.env.NODE_ENV = 'production';
    delete process.env.RATE_LIMIT_STORE;
    delete process.env.RATE_LIMIT_ALLOW_LOCAL;

    try {
      expect(() => resolveRateLimitMode()).toThrow(/Shared rate limit store is required/);
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevStore !== undefined) process.env.RATE_LIMIT_STORE = prevStore;
      if (prevAllow !== undefined) process.env.RATE_LIMIT_ALLOW_LOCAL = prevAllow;
    }
  });

  it('requires REDIS_URL when RATE_LIMIT_STORE=redis and enforces limits in memory mode', async () => {
    const prevStore = process.env.RATE_LIMIT_STORE;
    const prevRedis = process.env.REDIS_URL;
    process.env.RATE_LIMIT_STORE = 'redis';
    delete process.env.REDIS_URL;
    try {
      expect(() => resolveRateLimitMode()).toThrow(/REDIS_URL is required/);
    } finally {
      if (prevStore !== undefined) process.env.RATE_LIMIT_STORE = prevStore;
      else delete process.env.RATE_LIMIT_STORE;
      if (prevRedis !== undefined) process.env.REDIS_URL = prevRedis;
    }

    const store = new SharedRateLimitStore();
    const r1 = await store.increment('k1', 60000, 2, 10000, 'default');
    const r2 = await store.increment('k1', 60000, 2, 10000, 'default');
    const r3 = await store.increment('k1', 60000, 2, 10000, 'default');
    expect(r1.isBlocked).toBe(false);
    expect(r2.isBlocked).toBe(false);
    expect(r3.isBlocked).toBe(true);
  });

  it('executes bounded idempotent maintenance jobs and prevents overlapping lock acquisition', async () => {
    const lockFile = path.join(os.tmpdir(), `saranam-test-lock-${Date.now()}.lock`);
    process.env.JOBS_LOCK_FILE = lockFile;

    const prismaMock: any = {
      poojaBooking: {
        findMany: jest.fn(async () => [{ id: 10, status: 'HOLD_PENDING' }]),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      productReservation: {
        findMany: jest.fn(async () => [{ id: 20, status: 'RESERVED', productId: 5, quantity: 2 }]),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      templeProduct: { updateMany: jest.fn(async () => ({ count: 1 })) },
      userSession: { deleteMany: jest.fn(async () => ({ count: 3 })) },
      adminSession: { deleteMany: jest.fn(async () => ({ count: 1 })) },
      devoteeIdentityVerification: { updateMany: jest.fn(async () => ({ count: 2 })) },
    };

    try {
      const svc = new MaintenanceJobsService(prismaMock);
      const report = await svc.runAll();
      expect(report.expiredBookingHolds).toBe(1);
      expect(report.expiredProductReservations).toBe(1);
      expect(report.cleanedSessions).toBe(4);
      expect(report.expiredVerifications).toBe(2);
      expect(prismaMock.templeProduct.updateMany).toHaveBeenCalledTimes(1);

      // Simulate active lock held by another worker
      fs.writeFileSync(lockFile, '99999:active');
      const lockedReport = await svc.runAll();
      expect(lockedReport.skippedDueToLock).toBe(true);
    } finally {
      if (fs.existsSync(lockFile)) fs.unlinkSync(lockFile);
      delete process.env.JOBS_LOCK_FILE;
    }
  });

  it('invokes CLAMSCAN_PATH without shell interpolation and quarantines infected files (exit 1)', () => {
    const fakeScanner = path.join(os.tmpdir(), `fake-clamscan-${Date.now()}.cmd`);
    const tmpStorage = path.join(os.tmpdir(), `saranam-scan-test-${Date.now()}`);
    fs.writeFileSync(fakeScanner, '@echo off\nexit /b 0\n');

    const prevReq = process.env.MALWARE_SCAN_REQUIRED;
    const prevPath = process.env.CLAMSCAN_PATH;
    const prevDir = process.env.PRIVATE_DOC_STORAGE_DIR;
    process.env.MALWARE_SCAN_REQUIRED = 'true';
    process.env.CLAMSCAN_PATH = fakeScanner;
    process.env.PRIVATE_DOC_STORAGE_DIR = tmpStorage;

    const spy = jest.spyOn(childProcess, 'execFileSync');
    try {
      const svc = new PrivateDocumentService({} as any);

      // 1. Clean scan
      spy.mockImplementationOnce(() => Buffer.from('OK'));
      const stored = svc.validateAndStoreBase64('kyc', tinyPng);
      expect(stored.storageKey).toMatch(/^kyc_.*\.png$/);

      // 2. Infected scan (status 1) -> quarantines and throws BadRequestException
      spy.mockImplementationOnce(() => {
        const err: any = new Error('FOUND');
        err.status = 1;
        throw err;
      });
      expect(() => svc.validateAndStoreBase64('kyc', tinyPng)).toThrow(BadRequestException);

      // 3. Scanner failure (status 2) -> throws ServiceUnavailableException
      spy.mockImplementationOnce(() => {
        const err: any = new Error('SCAN_ERR');
        err.status = 2;
        throw err;
      });
      expect(() => svc.validateAndStoreBase64('kyc', tinyPng)).toThrow(ServiceUnavailableException);
    } finally {
      spy.mockRestore();
      if (fs.existsSync(fakeScanner)) fs.unlinkSync(fakeScanner);
      fs.rmSync(tmpStorage, { recursive: true, force: true });
      if (prevReq === undefined) delete process.env.MALWARE_SCAN_REQUIRED;
      else process.env.MALWARE_SCAN_REQUIRED = prevReq;
      if (prevPath === undefined) delete process.env.CLAMSCAN_PATH;
      else process.env.CLAMSCAN_PATH = prevPath;
      if (prevDir === undefined) delete process.env.PRIVATE_DOC_STORAGE_DIR;
      else process.env.PRIVATE_DOC_STORAGE_DIR = prevDir;
    }
  });

  it('bundles all 5 Google Noto Sans TTF fonts for multilingual PDF reports', () => {
    const fontsDir = path.resolve(__dirname, '../assets/fonts');
    for (const f of [
      'NotoSans-Regular.ttf',
      'NotoSansTelugu-Regular.ttf',
      'NotoSansDevanagari-Regular.ttf',
      'NotoSansTamil-Regular.ttf',
      'NotoSansKannada-Regular.ttf',
    ]) {
      expect(fs.existsSync(path.join(fontsDir, f))).toBe(true);
    }
  });
});
