import 'reflect-metadata';
import * as request from 'supertest';
import { createM6TestApp } from './m6-prisma-mock';

describe('M6 Temple Event Capacity, Duplicate Prevention & Cancellation', () => {
  it('enforces maxAttendees, rejects duplicate user registrations, and releases capacity on cancel', async () => {
    const { app, tokens, state } = await createM6TestApp();

    state.templeEvents.push({
      id: 2001,
      templeId: 1,
      title: 'Mandala Pooja Mahotsavam',
      startDate: new Date('2026-12-27T00:00:00.000Z'),
      registrationRequired: true,
      maxAttendees: 2,
      reservedAttendees: 0,
      maxPerRegistration: 2,
      isPaidEvent: false,
      status: 'PUBLISHED',
    });

    const reg1 = await request(app.getHttpServer())
      .post('/api/v1/events/2001/register')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({ participantCount: 2, idempotencyKey: 'evt-1' })
      .expect(201);
    expect(reg1.body.status).toBe('CONFIRMED');

    // Duplicate registration by same user -> 409
    await request(app.getHttpServer())
      .post('/api/v1/events/2001/register')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({ participantCount: 1, idempotencyKey: 'evt-dup' })
      .expect(409);

    // Capacity full for devotee2 -> 409
    await request(app.getHttpServer())
      .post('/api/v1/events/2001/register')
      .set('Authorization', `Bearer ${tokens.devotee2}`)
      .send({ participantCount: 1, idempotencyKey: 'evt-2' })
      .expect(409);

    // Devotee1 cancels -> capacity released -> devotee2 can register
    await request(app.getHttpServer())
      .post(`/api/v1/event-registrations/${reg1.body.id}/cancel`)
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({ reason: 'Cannot travel' })
      .expect(201);

    const reg2 = await request(app.getHttpServer())
      .post('/api/v1/events/2001/register')
      .set('Authorization', `Bearer ${tokens.devotee2}`)
      .send({ participantCount: 1, idempotencyKey: 'evt-2-retry' })
      .expect(201);
    expect(reg2.body.status).toBe('CONFIRMED');

    await app.close();
  });
});
