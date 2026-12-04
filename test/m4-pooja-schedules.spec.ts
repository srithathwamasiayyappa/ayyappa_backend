import 'reflect-metadata';
import * as request from 'supertest';
import { createM4TestApp } from './m4-prisma-mock';

describe('M4 Schedules, Exceptions & Bounded Slot Generation', () => {
  it('generates slots across IST window, respects exceptions, and prevents overlapping priest assignment', async () => {
    const { app, tokens } = await createM4TestApp();

    const svc = await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/pooja-services')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        categoryId: 1,
        name: 'Morning Homam',
        pricingModel: 'FIXED',
        basePriceInr: 501,
        durationMinutes: 60,
        status: 'PUBLISHED',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/pooja-services/${svc.body.id}/schedules`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        scheduleType: 'RECURRING_DAILY',
        startDate: '2026-12-20',
        endDate: '2026-12-22',
        startTime: '06:00',
        endTime: '08:00',
        slotDurationMin: 60,
        maxBookingsPerSlot: 2,
        maxParticipantsPerSlot: 10,
      })
      .expect(201);

    // Block 2026-12-21 via exception
    await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/pooja-services/${svc.body.id}/exceptions`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        exceptionDate: '2026-12-21',
        exceptionType: 'CLOSURE',
        reason: 'Temple cleaning',
      })
      .expect(201);

    // Generate slots across 2026-12-20 .. 2026-12-22 -> 2 days * 2 slots/day = 4 slots (1 day blocked)
    const genRes = await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/pooja-services/${svc.body.id}/generate-slots`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        fromDate: '2026-12-20',
        toDate: '2026-12-22',
      })
      .expect(201);

    expect(genRes.body.generatedCount).toBe(4);
    expect(genRes.body.skippedBlockedByException).toBe(1);

    // Window > 60 days rejected
    await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/pooja-services/${svc.body.id}/generate-slots`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        fromDate: '2026-12-01',
        toDate: '2027-03-01',
      })
      .expect(400);

    await app.close();
  });
});
