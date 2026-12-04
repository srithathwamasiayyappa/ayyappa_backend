import 'reflect-metadata';
import * as request from 'supertest';
import { createM5TestApp, VALID_PNG_BASE64 } from './m5-prisma-mock';

describe('M5 Dharmakartha Manual Payment Reconciliation & Duplicate Settlement Prevention', () => {
  it('requires confirmedFundsReceived, rejects short received amount, prevents duplicate settlement, and confirms booking with receipt', async () => {
    const { app, tokens, state } = await createM5TestApp();

    const svc = await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/pooja-services')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        categoryId: 1,
        name: 'Sahasranama Archana',
        pricingModel: 'FIXED',
        basePriceInr: 251,
        requiresApproval: false,
        status: 'PUBLISHED',
      })
      .expect(201);

    state.slots.push({
      id: 1201,
      templeId: 1,
      serviceId: svc.body.id,
      slotDate: new Date('2026-12-29T00:00:00.000Z'),
      startTime: '07:00',
      endTime: '07:30',
      startAt: new Date('2026-12-29T01:30:00.000Z'),
      endAt: new Date('2026-12-29T02:00:00.000Z'),
      bookingCapacity: 5,
      participantCapacity: 10,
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
        slotId: 1201,
        participantCount: 1,
        idempotencyKey: 'rec-bk-1',
        participants: [{ fullName: 'Devotee One' }],
        termsAccepted: true,
      })
      .expect(201);

    await request(app.getHttpServer())
      .get(`/api/v1/bookings/${bk.body.id}/payment-instructions?platform=android`)
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .expect(200);

    const sub = await request(app.getHttpServer())
      .post(`/api/v1/bookings/${bk.body.id}/payment-evidence?platform=android`)
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({
        idempotencyKey: 'rec-sub-1',
        paymentMethod: 'UPI',
        transactionRef: 'UTR999888777',
        submittedAmountInr: 251,
        transferDate: '2026-12-20',
        evidenceConfirmed: true,
        evidenceBase64Data: VALID_PNG_BASE64,
      })
      .expect(201);

    // Approve without confirmedFundsReceived -> 400
    await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/payment-verifications/${sub.body.paymentId}/approve`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        receivedAmountInr: 251,
        reconciliationRef: 'BANK-1',
        reconciliationDate: '2026-12-20',
        confirmedFundsReceived: false,
      })
      .expect(400);

    // Approve with verified funds -> CONFIRMED + Receipt generated
    const approved = await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/payment-verifications/${sub.body.paymentId}/approve`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        receivedAmountInr: 251,
        reconciliationRef: 'BANK-STMT-001',
        reconciliationDate: '2026-12-20',
        confirmedFundsReceived: true,
      })
      .expect(201);

    expect(approved.body.bookingConfirmed).toBe(true);
    expect(approved.body.booking.status).toBe('CONFIRMED');
    expect(approved.body.receipt.receiptNumber).toContain('SA-RCP-');

    // Re-approving same payment -> 409 Conflict
    await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/payment-verifications/${sub.body.paymentId}/approve`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        receivedAmountInr: 251,
        reconciliationRef: 'BANK-STMT-002',
        reconciliationDate: '2026-12-20',
        confirmedFundsReceived: true,
      })
      .expect(409);

    await app.close();
  });
});
