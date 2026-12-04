import 'reflect-metadata';
import * as request from 'supertest';
import { createM4TestApp } from './m4-prisma-mock';

describe('M4 Authorization, RBAC & Cross-Temple / Cross-User Isolation', () => {
  it('blocks unauthenticated bookings, devotee DK/Admin access, cross-user booking reads, and cross-temple DK actions', async () => {
    const { app, tokens, state } = await createM4TestApp();

    // Unauthenticated booking endpoints -> 401
    await request(app.getHttpServer()).get('/api/v1/bookings/me').expect(401);
    await request(app.getHttpServer()).post('/api/v1/bookings').send({}).expect(401);

    // Unauthenticated DK & Admin endpoints -> 401
    await request(app.getHttpServer())
      .get('/api/v1/dharma-kartha/temples/1/pooja-services')
      .expect(401);
    await request(app.getHttpServer()).get('/api/v1/admin/pooja-bookings').expect(401);

    // Devotee cannot call DK or Admin endpoints -> 403
    await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/pooja-services')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({ categoryId: 1, name: 'Hack Service' })
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/admin/pooja-bookings')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .expect(401);

    // DK2 (owns temple 2) cannot manage temple 1 -> 403
    await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/pooja-services')
      .set('Authorization', `Bearer ${tokens.dk2}`)
      .send({ categoryId: 1, name: 'Cross Temple Hack' })
      .expect(403);

    // Priest (member of temple 1) can view bookings, cannot create/approve services/bookings -> 403
    await request(app.getHttpServer())
      .get('/api/v1/dharma-kartha/temples/1/bookings')
      .set('Authorization', `Bearer ${tokens.priest1}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/pooja-services')
      .set('Authorization', `Bearer ${tokens.priest1}`)
      .send({ categoryId: 1, name: 'Priest Create Service' })
      .expect(403);

    // Cross-user booking access -> 403
    state.bookings.push({
      id: 950,
      bookingReference: 'SA-PB-PRIV-1',
      idempotencyKey: 'priv-950',
      userId: 10,
      templeId: 1,
      serviceId: 1,
      slotId: 1,
      status: 'REQUEST_SUBMITTED',
      paymentStatus: 'UNPAID_PENDING_M5',
      totalAmountInr: 100,
    });

    await request(app.getHttpServer())
      .get('/api/v1/bookings/950')
      .set('Authorization', `Bearer ${tokens.devotee2}`)
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/bookings/950/cancel-request')
      .set('Authorization', `Bearer ${tokens.devotee2}`)
      .send({ reason: 'Malicious cancel' })
      .expect(403);

    // Super Admin can moderate & toggle feature flags
    await request(app.getHttpServer())
      .get('/api/v1/admin/pooja-feature-flags')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .expect(200);

    await app.close();
  });
});
