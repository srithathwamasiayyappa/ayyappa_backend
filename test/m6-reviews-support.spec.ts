import 'reflect-metadata';
import * as request from 'supertest';
import { createM6TestApp } from './m6-prisma-mock';

describe('M6 Reviews Moderation, Public Reviews Gate & Support Ticket Isolation', () => {
  it('labels verified reviews, enforces public_reviews_enabled gate, and isolates support tickets', async () => {
    const { app, tokens, state } = await createM6TestApp();

    state.bookings.push({
      id: 4001,
      bookingReference: 'SA-PB-DONE',
      idempotencyKey: 'rev-4001',
      userId: 10,
      templeId: 1,
      serviceId: 1,
      slotId: 1,
      status: 'COMPLETED',
      paymentStatus: 'VERIFIED',
    });

    // Public reviews disabled by default -> 403
    await request(app.getHttpServer()).get('/api/v1/temples/1/reviews').expect(403);

    // Devotee creates review linked to COMPLETED booking -> isVerifiedInteraction = true, status = PENDING
    const rev = await request(app.getHttpServer())
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({
        templeId: 1,
        resourceType: 'POOJA_BOOKING',
        resourceId: 4001,
        rating: 5,
        comment: 'Divine darshan and smooth pooja.',
      })
      .expect(201);
    expect(rev.body.isVerifiedInteraction).toBe(true);
    expect(rev.body.status).toBe('PENDING');

    // Super Admin publishes review
    const mod = await request(app.getHttpServer())
      .patch(`/api/v1/admin/reviews/${rev.body.id}/moderate`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ status: 'PUBLISHED', reason: 'Verified feedback' })
      .expect(200);
    expect(mod.body.status).toBe('PUBLISHED');

    // Support ticket isolation: devotee1 creates ticket, devotee2 cannot reply -> 403
    const tkt = await request(app.getHttpServer())
      .post('/api/v1/support-tickets')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({
        templeId: 1,
        subject: 'Slot Timing Question',
        message: 'What is reporting time?',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/support-tickets/${tkt.body.id}/reply`)
      .set('Authorization', `Bearer ${tokens.devotee2}`)
      .send({ message: 'Cross-user reply' })
      .expect(403);

    await app.close();
  });
});
