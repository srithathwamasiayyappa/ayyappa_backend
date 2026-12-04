import 'reflect-metadata';
import * as request from 'supertest';
import { createM5TestApp } from './m5-prisma-mock';

describe('M5 Payment Authorization, Financial RBAC & Cross-Temple / Cross-User Isolation', () => {
  it('blocks devotee/editor/viewer from approving payment accounts or reconciling funds and enforces receipt privacy', async () => {
    const { app, tokens, state } = await createM5TestApp();

    state.bookingReceipts.push({
      id: 1501,
      bookingId: 1500,
      receiptNumber: 'SA-RCP-1500',
      verificationCode: 'V1500',
      templeId: 1,
      templeLegalName: 'Sabarimala Trust',
      bookingReference: 'SA-PB-1500',
      devoteeName: 'Devotee One',
      serviceName: 'Abhishekam',
      serviceDate: '2026-12-30',
      slotTimeLabel: '06:00 - 06:30',
      verifiedAmountInr: 500,
      paymentMethod: 'UPI',
      status: 'ISSUED',
    });
    state.bookings.push({
      id: 1500,
      bookingReference: 'SA-PB-1500',
      idempotencyKey: 'auth-1500',
      userId: 10,
      templeId: 1,
      serviceId: 1,
      slotId: 1,
      status: 'CONFIRMED',
      paymentStatus: 'VERIFIED',
    });

    // Devotee cannot approve temple payment accounts -> 401 (ADMIN_AUDIENCE)
    await request(app.getHttpServer())
      .post('/api/v1/admin/temple-payment-accounts/1/review')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({ decision: 'APPROVED', reason: 'Self-approve' })
      .expect(401);

    // DK cannot approve own temple payment account via admin endpoint -> 401
    await request(app.getHttpServer())
      .post('/api/v1/admin/temple-payment-accounts/1/review')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({ decision: 'APPROVED', reason: 'Self-approve' })
      .expect(401);

    // Content EDITOR cannot approve/reconcile payments or create payment accounts -> 403
    await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/payment-accounts')
      .set('Authorization', `Bearer ${tokens.editor1}`)
      .send({ accountHolderName: 'Hack', upiId: 'hack@upi' })
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/payment-verifications/1/approve')
      .set('Authorization', `Bearer ${tokens.editor1}`)
      .send({
        receivedAmountInr: 100,
        reconciliationRef: 'R',
        reconciliationDate: '2026-12-20',
        confirmedFundsReceived: true,
      })
      .expect(403);

    // VIEWER can read queue (200) but cannot approve payments (403)
    await request(app.getHttpServer())
      .get('/api/v1/dharma-kartha/temples/1/payment-verifications')
      .set('Authorization', `Bearer ${tokens.viewer1}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/payment-verifications/1/approve')
      .set('Authorization', `Bearer ${tokens.viewer1}`)
      .send({
        receivedAmountInr: 100,
        reconciliationRef: 'R',
        reconciliationDate: '2026-12-20',
        confirmedFundsReceived: true,
      })
      .expect(403);

    // Cross-temple DK2 cannot read Temple 1 payment queue -> 403
    await request(app.getHttpServer())
      .get('/api/v1/dharma-kartha/temples/1/payment-verifications')
      .set('Authorization', `Bearer ${tokens.dk2}`)
      .expect(403);

    // Cross-user Devotee 2 cannot download Devotee 1's receipt -> 403
    await request(app.getHttpServer())
      .get('/api/v1/bookings/1500/receipt')
      .set('Authorization', `Bearer ${tokens.devotee2}`)
      .expect(403);

    // Owner Devotee 1 can view own receipt -> 200
    await request(app.getHttpServer())
      .get('/api/v1/bookings/1500/receipt')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .expect(200);

    await app.close();
  });
});
