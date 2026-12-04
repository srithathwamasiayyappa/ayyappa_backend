import 'reflect-metadata';
import * as request from 'supertest';
import { createM4TestApp } from './m4-prisma-mock';

describe('M4 Public Slot Availability & Capacity Calculation', () => {
  it('excludes blocked/cancelled slots & returns accurate remaining booking and participant counts', async () => {
    const { app, tokens, state } = await createM4TestApp();

    const svc = await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/pooja-services')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        categoryId: 2,
        name: 'Evening Deeparadhana',
        pricingModel: 'FIXED',
        basePriceInr: 100,
        status: 'PUBLISHED',
      })
      .expect(201);

    state.slots.push(
      {
        id: 701,
        templeId: 1,
        serviceId: svc.body.id,
        slotDate: new Date('2026-12-25T00:00:00.000Z'),
        startTime: '18:00',
        endTime: '18:30',
        startAt: new Date('2026-12-25T12:30:00.000Z'),
        endAt: new Date('2026-12-25T13:00:00.000Z'),
        bookingCapacity: 3,
        participantCapacity: 10,
        reservedBookings: 1,
        reservedParticipants: 3,
        status: 'LIMITED',
      },
      {
        id: 702,
        templeId: 1,
        serviceId: svc.body.id,
        slotDate: new Date('2026-12-25T00:00:00.000Z'),
        startTime: '18:30',
        endTime: '19:00',
        startAt: new Date('2026-12-25T13:00:00.000Z'),
        endAt: new Date('2026-12-25T13:30:00.000Z'),
        bookingCapacity: 3,
        participantCapacity: 10,
        reservedBookings: 0,
        reservedParticipants: 0,
        status: 'BLOCKED',
      },
    );

    const avail = await request(app.getHttpServer())
      .get(`/api/v1/temples/1/pooja-services/${svc.body.id}/availability?fromDate=2026-12-25&toDate=2026-12-25`)
      .expect(200);

    expect(avail.body.dates).toHaveLength(1);
    expect(avail.body.dates[0].availableSlotsCount).toBe(1);
    expect(avail.body.dates[0].totalRemainingBookings).toBe(2);
    expect(avail.body.dates[0].totalRemainingParticipants).toBe(7);

    const slots = await request(app.getHttpServer())
      .get(`/api/v1/temples/1/pooja-services/${svc.body.id}/slots?date=2026-12-25`)
      .expect(200);
    expect(slots.body).toHaveLength(1);
    expect(slots.body[0].id).toBe(701);
    expect(slots.body[0].remainingBookings).toBe(2);

    await app.close();
  });
});
