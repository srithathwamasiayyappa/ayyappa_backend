import 'reflect-metadata';
import * as request from 'supertest';
import { createM6TestApp } from './m6-prisma-mock';

describe('M6 QR Access Passes, Check-In & Replay Prevention', () => {
  it('blocks passes for unconfirmed bookings, blocks cross-temple check-in, and prevents duplicate QR redemption', async () => {
    const { app, tokens, state } = await createM6TestApp();

    state.bookings.push(
      {
        id: 3001,
        bookingReference: 'SA-PB-UNCONF',
        idempotencyKey: 'qr-3001',
        userId: 10,
        templeId: 1,
        serviceId: 1,
        slotId: 1,
        status: 'AWAITING_PAYMENT',
        paymentStatus: 'AWAITING_PAYMENT',
      },
      {
        id: 3002,
        bookingReference: 'SA-PB-CONF',
        idempotencyKey: 'qr-3002',
        userId: 10,
        templeId: 1,
        serviceId: 1,
        slotId: 1,
        status: 'CONFIRMED',
        paymentStatus: 'VERIFIED',
      },
    );

    // Unconfirmed booking cannot get QR pass -> 409
    await request(app.getHttpServer())
      .post('/api/v1/access-passes')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({ resourceType: 'POOJA_BOOKING', resourceId: 3001 })
      .expect(409);

    // Confirmed booking gets active QR pass
    const passRes = await request(app.getHttpServer())
      .post('/api/v1/access-passes')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({ resourceType: 'POOJA_BOOKING', resourceId: 3002 })
      .expect(201);
    expect(passRes.body.status).toBe('ACTIVE');

    // Cross-temple DK2 cannot check in Temple 1 pass -> 403
    await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/2/check-in')
      .set('Authorization', `Bearer ${tokens.dk2}`)
      .send({ passCode: passRes.body.passCode })
      .expect(403);

    // Temple 1 DK1 checks in pass -> 201
    const scan1 = await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/check-in')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({ passCode: passRes.body.passCode })
      .expect(201);
    expect(scan1.body.checkedIn).toBe(true);

    // Duplicate scan blocked -> 409
    await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/check-in')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({ passCode: passRes.body.passCode })
      .expect(409);

    await app.close();
  });
});
