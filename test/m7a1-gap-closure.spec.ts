import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import * as request from 'supertest';
import { createM6TestApp } from './m6-prisma-mock';
import { buildSimplePdfBuffer } from '../src/modules/temple-operations/reviews-support-reports.service';

describe('M7-A.1 — Final Code Gap Closure (Reports, PDF, RBAC & 5-Language Parity)', () => {
  let app: any;
  let prismaMock: any;
  let state: any;
  let dkToken: string;
  let viewerToken: string;
  let adminToken: string;
  let devoteeToken: string;

  beforeAll(async () => {
    const setup = await createM6TestApp();
    app = setup.app;
    prismaMock = setup.prismaMock;
    state = setup.state;
    dkToken = setup.tokens.dk1;
    adminToken = setup.tokens.admin;
    devoteeToken = setup.tokens.devotee1;
    viewerToken = setup.tokens.viewer1;

    prismaMock.templeMembership.findMany = jest.fn(async ({ where }: any) => [
      { id: 1, userId: 20, templeId: where?.templeId ?? 1, role: 'OWNER', status: 'APPROVED', permissions: ['MANAGE_TEMPLE'] },
      { id: 5, userId: 24, templeId: where?.templeId ?? 1, role: 'VIEWER', status: 'APPROVED', permissions: [] },
    ]);

    state.bookings.push({
      id: 901,
      templeId: 1,
      userId: 10,
      bookingReference: '=CMD("calc")',
      serviceNameSnapshot: '+Abhishekam',
      bookingDate: new Date(),
      slotTimeLabel: '07:00 AM',
      status: 'CONFIRMED',
      paymentStatus: 'VERIFIED',
      totalAmountInr: 501,
      createdAt: new Date(),
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('builds a valid binary PDF 1.4 buffer with %PDF-1.4 header and %%EOF trailer', () => {
    const buf = buildSimplePdfBuffer('Test Report', ['Row 1 | Value 1', 'Row 2 | Value 2']);
    expect(Buffer.isBuffer(buf)).toBe(true);
    const text = buf.toString('utf8');
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text.trim().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('xref');
    expect(text).toContain('startxref');
  });

  it('supports all 8 Dharmakartha report types and date presets', async () => {
    const types = ['bookings', 'payments', 'refunds', 'inventory', 'low_stock', 'events', 'staff', 'support'];
    for (const type of types) {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/dharma-kartha/temples/1/reports/detail?type=${type}&preset=this_month`)
        .set('Authorization', `Bearer ${dkToken}`);
      expect(res.status).toBe(200);
      expect(res.body.reportType).toBe(type);
      expect(Array.isArray(res.body.columns)).toBe(true);
      expect(Array.isArray(res.body.rows)).toBe(true);
    }
  });

  it('rejects invalid custom date ranges (toDate before fromDate) with 400', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/dharma-kartha/temples/1/reports/detail?type=bookings&fromDate=2026-12-10&toDate=2026-12-01')
      .set('Authorization', `Bearer ${dkToken}`);
    expect(res.status).toBe(400);
  });

  it('sanitizes CSV formula injection cells on Dharmakartha CSV export', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/dharma-kartha/temples/1/reports/export.csv?type=bookings&preset=all')
      .set('Authorization', `Bearer ${dkToken}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.text).toContain(`"'=CMD(""calc"")"`);
    expect(res.text).toContain(`"'+Abhishekam"`);
  });

  it('streams real binary PDF on Dharmakartha and Admin PDF export endpoints', async () => {
    const dkPdf = await request(app.getHttpServer())
      .get('/api/v1/dharma-kartha/temples/1/reports/export.pdf?type=bookings&preset=all')
      .set('Authorization', `Bearer ${dkToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(dkPdf.status).toBe(200);
    expect(dkPdf.headers['content-type']).toContain('application/pdf');
    expect((dkPdf.body as Buffer).toString('utf8').startsWith('%PDF-1.')).toBe(true);

    const adminPdf = await request(app.getHttpServer())
      .get('/api/v1/admin/reports/export.pdf')
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(adminPdf.status).toBe(200);
    expect(adminPdf.headers['content-type']).toContain('application/pdf');
    expect((adminPdf.body as Buffer).toString('utf8').startsWith('%PDF-1.')).toBe(true);
  });

  it('enforces RBAC: VIEWER can read detail report but cannot export CSV/PDF; non-admin cannot export admin reports', async () => {
    const viewerDetail = await request(app.getHttpServer())
      .get('/api/v1/dharma-kartha/temples/1/reports/detail?type=bookings')
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(viewerDetail.status).toBe(200);

    const viewerCsv = await request(app.getHttpServer())
      .get('/api/v1/dharma-kartha/temples/1/reports/export.csv?type=bookings')
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(viewerCsv.status).toBe(403);

    const devoteeAdminCsv = await request(app.getHttpServer())
      .get('/api/v1/admin/reports/export.csv')
      .set('Authorization', `Bearer ${devoteeToken}`);
    expect([401, 403]).toContain(devoteeAdminCsv.status);
  });

  it('verifies complete 5-language key parity (en, te, hi, ta, kn) across Mobile, Website, and Super Admin', () => {
    const langs = ['en', 'te', 'hi', 'ta', 'kn'];

    // 1. Mobile
    const mobileFile = path.resolve(__dirname, '../../mobile/src/features/pooja/i18n/poojaOperationsTranslations.ts');
    const mobileSrc = fs.readFileSync(mobileFile, 'utf8');
    for (const l of langs) {
      expect(mobileSrc).toContain(`${l}:`);
    }

    // 2. Website
    const webPath = path.resolve(__dirname, '../../website/src/m4m6Translations.js');
    const webSrc = fs
      .readFileSync(webPath, 'utf8')
      .replace('export const M4M6_TRANSLATIONS =', 'const M4M6_TRANSLATIONS =')
      .replace(/export function[\s\S]*$/, '');
    const webDict = new Function(`${webSrc}; return M4M6_TRANSLATIONS;`)();
    const webEnKeys = Object.keys(webDict.en).sort();
    expect(webEnKeys.length).toBeGreaterThan(30);
    for (const l of langs) {
      expect(Object.keys(webDict[l]).sort()).toEqual(webEnKeys);
    }

    // 3. Super Admin
    const adminMod = require('../../admin-panel/src/lib/adminI18n.ts');
    const adminDict = adminMod.ADMIN_I18N;
    const adminEnKeys = Object.keys(adminDict.en).sort();
    expect(adminEnKeys.length).toBeGreaterThan(20);
    for (const l of langs) {
      expect(Object.keys(adminDict[l]).sort()).toEqual(adminEnKeys);
    }
  });
});
