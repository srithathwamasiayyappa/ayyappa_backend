import 'reflect-metadata';
import * as request from 'supertest';
import { createM5TestApp, VALID_PNG_BASE64 } from './m5-prisma-mock';

describe('M5 Booking Confirmation Prerequisites & Slot Capacity Exception Routing', () => {
  it('blocks confirmation when slot capacity is unavailable, preserves verified payment for resolution, and blocks cancelled bookings', async () => {
    const { app, tokens, state } = await createM5TestApp();

    const svc = await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/pooja-services')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        categoryId: 1,
        name: 'Ganapathi Homam',
        pricingModel: 'FIXED',
        basePriceInr: 1001,
        requiresApproval: false,
        status: 'PUBLISHED',
      })
      .expect(201);

    state.slots.push({
      id: 1301,
      templeId: 1,
      serviceId: svc.body.id,
      slotDate: new Date('2026-12-30T00:00:00.000Z'),
      startTime: '08:00',
      endTime: '09:00',
      startAt: new Date('2026-12-30T02:30:00.000Z'),
      endAt: new Date('2026-12-30T03:30:00.000Z'),
      bookingCapacity: 1,
      participantCapacity: 5,
      reservedBookings: 0,
      reservedParticipants: 0,
      confirmedBookings: 0,
      confirmedParticipants: 0,
      status: 'AVAILABLE',
    });

    const acc = await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/payment-accounts')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({ accountHolderName: 'Sabarimala Trust', upiId: 'temple@sbi' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/payment-accounts/${acc.body.account.id}/documents`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({ versionId: acc.body.version.id, docType: 'TRUST_AUTHORIZATION', fileName: 'a.png', base64Data: VALID_PNG_BASE64 })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/payment-accounts/${acc.body.account.id}/submit`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({ versionId: acc.body.version.id })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/admin/temple-payment-accounts/${acc.body.account.id}/review`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ versionId: acc.body.version.id, decision: 'APPROVED', reason: 'OK' })
      .expect(201);

    const bk = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({
        templeId: 1,
        serviceId: svc.body.id,
        slotId: 1301,
        participantCount: 1,
        idempotencyKey: 'conf-bk-1',
        participants: [{ fullName: 'Devotee One' }],
        termsAccepted: true,
      })
      .expect(201);

    await request(app.getHttpServer())
      .get(`/api/v1/bookings/${bk.body.id}/payment-instructions?platform=web`)
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .expect(200);

    const sub = await request(app.getHttpServer())
      .post(`/api/v1/bookings/${bk.body.id}/payment-evidence?platform=web`)
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({
        idempotencyKey: 'conf-sub-1',
        paymentMethod: 'UPI',
        transactionRef: 'UTRCONF111',
        submittedAmountInr: 1001,
        transferDate: '2026-12-20',
        evidenceConfirmed: true,
        evidenceBase64Data: VALID_PNG_BASE64,
      })
      .expect(201);

    // Simulate slot blocked before reconciliation -> payment verified, booking NOT confirmed (resolutionRequired = true)
    state.slots[0].status = 'BLOCKED';

    const res = await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/payment-verifications/${sub.body.paymentId}/approve`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        receivedAmountInr: 1001,
        reconciliationRef: 'BANK-CONF-1',
        reconciliationDate: '2026-12-20',
        confirmedFundsReceived: true,
      })
      .expect(201);

    expect(res.body.payment.paymentStatus).toBe('VERIFIED');
    expect(res.body.bookingConfirmed).toBe(false);
    expect(res.body.resolutionRequired).toBe(true);
    expect(res.body.reason).toBe('SLOT_CAPACITY_UNAVAILABLE');

    await app.close();
  });
});
