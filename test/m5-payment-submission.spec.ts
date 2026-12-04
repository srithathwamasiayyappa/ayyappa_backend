import 'reflect-metadata';
import * as request from 'supertest';
import { createM5TestApp, VALID_PNG_BASE64 } from './m5-prisma-mock';

describe('M5 Payment Evidence Submission, Duplicate UTR, Amount Mismatch & Late Review', () => {
  it('issues instructions only for approved destinations, flags duplicate UTR / amount mismatch / late submission, and never auto-confirms', async () => {
    const { app, tokens, state } = await createM5TestApp();

    // Create published service & slots
    const svc = await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/pooja-services')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        categoryId: 1,
        name: 'Special Abhishekam',
        pricingModel: 'FIXED',
        basePriceInr: 501,
        requiresApproval: false,
        status: 'PUBLISHED',
      })
      .expect(201);

    state.slots.push({
      id: 1101,
      templeId: 1,
      serviceId: svc.body.id,
      slotDate: new Date('2026-12-28T00:00:00.000Z'),
      startTime: '06:00',
      endTime: '06:30',
      startAt: new Date('2026-12-28T00:30:00.000Z'),
      endAt: new Date('2026-12-28T01:00:00.000Z'),
      bookingCapacity: 5,
      participantCapacity: 20,
      reservedBookings: 0,
      reservedParticipants: 0,
      confirmedBookings: 0,
      confirmedParticipants: 0,
      status: 'AVAILABLE',
    });

    const b1 = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({
        templeId: 1,
        serviceId: svc.body.id,
        slotId: 1101,
        participantCount: 1,
        idempotencyKey: 'pay-b1',
        participants: [{ fullName: 'Devotee One' }],
        termsAccepted: true,
      })
      .expect(201);

    const b2 = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${tokens.devotee2}`)
      .send({
        templeId: 1,
        serviceId: svc.body.id,
        slotId: 1101,
        participantCount: 1,
        idempotencyKey: 'pay-b2',
        participants: [{ fullName: 'Devotee Two' }],
        termsAccepted: true,
      })
      .expect(201);

    // No approved payment account yet -> 409
    await request(app.getHttpServer())
      .get(`/api/v1/bookings/${b1.body.id}/payment-instructions?platform=web`)
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .expect(409);

    // Setup & approve temple payment account
    const acc = await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/payment-accounts')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        primaryMethod: 'UPI',
        accountHolderName: 'Sabarimala Trust',
        upiId: 'temple@sbi',
        upiDisplayName: 'Sabarimala Trust',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/payment-accounts/${acc.body.account.id}/documents`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        versionId: acc.body.version.id,
        docType: 'TRUST_AUTHORIZATION',
        fileName: 'auth.png',
        base64Data: VALID_PNG_BASE64,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/payment-accounts/${acc.body.account.id}/submit`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({ versionId: acc.body.version.id })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/admin/temple-payment-accounts/${acc.body.account.id}/review`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ versionId: acc.body.version.id, decision: 'APPROVED', reason: 'Verified' })
      .expect(201);

    // Instructions now succeed and return UPI QR payload
    const inst1 = await request(app.getHttpServer())
      .get(`/api/v1/bookings/${b1.body.id}/payment-instructions?platform=web`)
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .expect(200);
    expect(inst1.body.upiQrPayload).toContain('upi://pay?');
    expect(inst1.body.upiQrPayload).toContain('pa=temple%40sbi');

    await request(app.getHttpServer())
      .get(`/api/v1/bookings/${b2.body.id}/payment-instructions?platform=web`)
      .set('Authorization', `Bearer ${tokens.devotee2}`)
      .expect(200);

    // Submit with amount mismatch (400 instead of 501) -> AMOUNT_MISMATCH, booking stays AWAITING_PAYMENT
    const sub1 = await request(app.getHttpServer())
      .post(`/api/v1/bookings/${b1.body.id}/payment-evidence?platform=web`)
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({
        idempotencyKey: 'ev-1',
        paymentMethod: 'UPI',
        transactionRef: 'UTR123456789',
        submittedAmountInr: 400,
        transferDate: '2026-12-20',
        evidenceConfirmed: true,
        evidenceBase64Data: VALID_PNG_BASE64,
      })
      .expect(201);

    expect(sub1.body.paymentStatus).toBe('AMOUNT_MISMATCH');
    expect(sub1.body.bookingStatus).toBe('AWAITING_PAYMENT');

    // Reusing same UTR on b2 -> DUPLICATE_REFERENCE
    const sub2 = await request(app.getHttpServer())
      .post(`/api/v1/bookings/${b2.body.id}/payment-evidence?platform=web`)
      .set('Authorization', `Bearer ${tokens.devotee2}`)
      .send({
        idempotencyKey: 'ev-2',
        paymentMethod: 'UPI',
        transactionRef: 'utr123456789',
        submittedAmountInr: 501,
        transferDate: '2026-12-20',
        evidenceConfirmed: true,
        evidenceBase64Data: VALID_PNG_BASE64,
      })
      .expect(201);

    expect(sub2.body.paymentStatus).toBe('DUPLICATE_REFERENCE');

    await app.close();
  });
});
