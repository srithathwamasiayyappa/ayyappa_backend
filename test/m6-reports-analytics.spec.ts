import 'reflect-metadata';
import * as request from 'supertest';
import { createM6TestApp } from './m6-prisma-mock';

describe('M6 Temple Reports, Verified-Only Financials & CSV Formula Injection Protection', () => {
  it('excludes unverified payments from verified totals and escapes formula prefixes in CSV export', async () => {
    const { app, tokens, state } = await createM6TestApp();

    state.bookings.push({
      id: 5001,
      bookingReference: 'SA-PB-CSV',
      idempotencyKey: 'csv-5001',
      userId: 10,
      templeId: 1,
      serviceId: 1,
      slotId: 1,
      serviceNameSnapshot: '=CMD|calc',
      bookingDate: new Date('2026-12-30T00:00:00.000Z'),
      slotTimeLabel: '06:00 - 06:30',
      status: 'CONFIRMED',
      paymentStatus: 'EVIDENCE_SUBMITTED',
      totalAmountInr: 500,
    });

    state.bookingPayments.push({
      id: 5050,
      bookingId: 5001,
      userId: 10,
      templeId: 1,
      expectedAmountInr: 500,
      verifiedAmountInr: null,
      paymentStatus: 'EVIDENCE_SUBMITTED',
    });

    const report = await request(app.getHttpServer())
      .get('/api/v1/dharma-kartha/temples/1/reports/operations')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .expect(200);

    // Unverified payment must NOT be counted as verified temple receipt
    expect(report.body.financials.verifiedTemplePaymentsInr).toBe(0);

    // CSV export escapes leading '=' to prevent spreadsheet formula injection
    const csvRes = await request(app.getHttpServer())
      .get('/api/v1/dharma-kartha/temples/1/reports/bookings.csv')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .expect(200);
    expect(csvRes.text).toContain(`"'=CMD|calc"`);

    // VIEWER cannot export bookings CSV -> 403
    await request(app.getHttpServer())
      .get('/api/v1/dharma-kartha/temples/1/reports/bookings.csv')
      .set('Authorization', `Bearer ${tokens.viewer1}`)
      .expect(403);

    await app.close();
  });
});
