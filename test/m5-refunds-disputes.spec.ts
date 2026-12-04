import 'reflect-metadata';
import * as request from 'supertest';
import { createM5TestApp, VALID_PNG_BASE64 } from './m5-prisma-mock';

describe('M5 Manual Refunds, Cap Enforcement & Payment Disputes', () => {
  it('prevents refunds exceeding verified amount, prevents duplicate refunds, requires verification after refund evidence, and handles disputes', async () => {
    const { app, tokens, state } = await createM5TestApp();

    // Seed booking & verified payment
    state.bookings.push({
      id: 1401,
      bookingReference: 'SA-PB-REF-1',
      idempotencyKey: 'ref-bk-1',
      userId: 10,
      templeId: 1,
      serviceId: 1,
      slotId: 1,
      bookingDate: new Date('2026-12-30T00:00:00.000Z'),
      slotTimeLabel: '07:00 - 07:30',
      participantCount: 1,
      totalAmountInr: 500,
      status: 'CONFIRMED',
      paymentStatus: 'VERIFIED',
    });

    state.bookingPayments.push({
      id: 1450,
      bookingId: 1401,
      userId: 10,
      templeId: 1,
      expectedAmountInr: 500,
      verifiedAmountInr: 500,
      currency: 'INR',
      paymentStatus: 'VERIFIED',
    });

    // Request refund > verified amount -> 400
    await request(app.getHttpServer())
      .post('/api/v1/bookings/1401/refund-request')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({ reason: 'Over-refund attempt', requestedAmountInr: 600 })
      .expect(400);

    // Valid partial refund request (250)
    const refReq = await request(app.getHttpServer())
      .post('/api/v1/bookings/1401/refund-request')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({ reason: 'Unable to attend', requestedAmountInr: 250 })
      .expect(201);
    expect(refReq.body.status).toBe('REQUESTED');

    // Duplicate active refund request -> 409
    await request(app.getHttpServer())
      .post('/api/v1/bookings/1401/refund-request')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({ reason: 'Duplicate', requestedAmountInr: 100 })
      .expect(409);

    // DK uploads refund evidence -> status becomes EVIDENCE_SUBMITTED (not auto-verified!)
    const evRes = await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/refunds/${refReq.body.id}/evidence`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        refundTransactionRef: 'REFUTR12345',
        refundMethod: 'UPI',
        fileName: 'refund.png',
        base64Data: VALID_PNG_BASE64,
      })
      .expect(201);
    expect(evRes.body.status).toBe('EVIDENCE_SUBMITTED');

    // DK explicitly verifies refund -> REFUND_VERIFIED + payment becomes PARTIALLY_REFUNDED
    const verRes = await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/refunds/${refReq.body.id}/review`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        decision: 'REFUND_VERIFIED',
        approvedAmountInr: 250,
        refundMethod: 'UPI',
        refundTransactionRef: 'REFUTR12345',
        notes: 'Partial refund reconciled in bank statement',
      })
      .expect(201);
    expect(verRes.body.status).toBe('REFUND_VERIFIED');
    expect(state.bookingPayments[0].paymentStatus).toBe('PARTIALLY_REFUNDED');

    // Devotee creates dispute & Admin resolves
    const dsp = await request(app.getHttpServer())
      .post('/api/v1/bookings/1401/disputes')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({
        category: 'INCORRECT_AMOUNT',
        description: 'Partial refund inquiry',
      })
      .expect(201);

    // Cross-user cannot raise dispute on booking 1401 -> 403
    await request(app.getHttpServer())
      .post('/api/v1/bookings/1401/disputes')
      .set('Authorization', `Bearer ${tokens.devotee2}`)
      .send({ category: 'OTHER', description: 'Hack dispute' })
      .expect(403);

    const resolved = await request(app.getHttpServer())
      .post(`/api/v1/admin/payment-disputes/${dsp.body.id}/review`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ status: 'RESOLVED', resolutionNote: 'Verified partial refund policy' })
      .expect(201);
    expect(resolved.body.status).toBe('RESOLVED');

    await app.close();
  });
});
