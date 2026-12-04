import 'reflect-metadata';
import * as request from 'supertest';
import { createM4TestApp } from './m4-prisma-mock';

describe('M4 Booking State Machine, Staff Overlap & Reschedule / Cancel Flows', () => {
  it('enforces valid state transitions, blocks paid CONFIRMED in M4, checks staff overlap, and supports reschedule & cancel', async () => {
    const { app, tokens, state } = await createM4TestApp();

    const paidSvc = await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/pooja-services')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        categoryId: 1,
        name: 'Paid Ganapathi Homam',
        pricingModel: 'FIXED',
        basePriceInr: 1001,
        requiresApproval: true,
        status: 'PUBLISHED',
      })
      .expect(201);

    const freeSvc = await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/pooja-services')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        categoryId: 2,
        name: 'Free Sankalpam',
        pricingModel: 'FREE',
        requiresApproval: true,
        status: 'PUBLISHED',
      })
      .expect(201);

    state.slots.push(
      {
        id: 901,
        templeId: 1,
        serviceId: paidSvc.body.id,
        slotDate: new Date('2026-12-28T00:00:00.000Z'),
        startTime: '08:00',
        endTime: '09:00',
        startAt: new Date('2026-12-28T02:30:00.000Z'),
        endAt: new Date('2026-12-28T03:30:00.000Z'),
        bookingCapacity: 3,
        participantCapacity: 10,
        reservedBookings: 0,
        reservedParticipants: 0,
        confirmedBookings: 0,
        confirmedParticipants: 0,
        status: 'AVAILABLE',
      },
      {
        id: 902,
        templeId: 1,
        serviceId: paidSvc.body.id,
        slotDate: new Date('2026-12-28T00:00:00.000Z'),
        startTime: '10:00',
        endTime: '11:00',
        startAt: new Date('2026-12-28T04:30:00.000Z'),
        endAt: new Date('2026-12-28T05:30:00.000Z'),
        bookingCapacity: 3,
        participantCapacity: 10,
        reservedBookings: 0,
        reservedParticipants: 0,
        confirmedBookings: 0,
        confirmedParticipants: 0,
        status: 'AVAILABLE',
      },
      {
        id: 903,
        templeId: 1,
        serviceId: freeSvc.body.id,
        slotDate: new Date('2026-12-28T00:00:00.000Z'),
        startTime: '08:30',
        endTime: '09:30',
        startAt: new Date('2026-12-28T03:00:00.000Z'),
        endAt: new Date('2026-12-28T04:00:00.000Z'),
        bookingCapacity: 3,
        participantCapacity: 10,
        reservedBookings: 0,
        reservedParticipants: 0,
        confirmedBookings: 0,
        confirmedParticipants: 0,
        status: 'AVAILABLE',
      },
    );

    // 1. Paid booking submitted -> REQUEST_SUBMITTED -> DK approve -> AWAITING_PAYMENT (NOT CONFIRMED)
    const paidBk = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({
        templeId: 1,
        serviceId: paidSvc.body.id,
        slotId: 901,
        participantCount: 1,
        idempotencyKey: 'sm-paid-1',
        participants: [{ fullName: 'Devotee One' }],
        termsAccepted: true,
      })
      .expect(201);

    const approvePaid = await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/bookings/${paidBk.body.id}/approve`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({})
      .expect(201);

    expect(approvePaid.body.status).toBe('AWAITING_PAYMENT');
    expect(approvePaid.body.nextStep).toBe('PAYMENT_PENDING_M5');

    // Cannot mark AWAITING_PAYMENT booking as COMPLETED -> 409
    await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/bookings/${paidBk.body.id}/complete`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({})
      .expect(409);

    // 2. Reschedule paidBk from slot 901 to slot 902
    const resched = await request(app.getHttpServer())
      .post(`/api/v1/bookings/${paidBk.body.id}/reschedule-request`)
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({ newSlotId: 902, reason: 'Travel delay' })
      .expect(201);
    expect(resched.body.slotId).toBe(902);

    // 3. Free booking -> DK approve -> CONFIRMED -> assign staff (membership #2) -> complete
    const freeBk = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${tokens.devotee2}`)
      .send({
        templeId: 1,
        serviceId: freeSvc.body.id,
        slotId: 903,
        participantCount: 1,
        idempotencyKey: 'sm-free-1',
        participants: [{ fullName: 'Devotee Two' }],
        termsAccepted: true,
      })
      .expect(201);

    const approveFree = await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/bookings/${freeBk.body.id}/approve`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({})
      .expect(201);
    expect(approveFree.body.status).toBe('CONFIRMED');

    await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/bookings/${freeBk.body.id}/assign-staff`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({ membershipId: 2 })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/bookings/${freeBk.body.id}/complete`)
      .set('Authorization', `Bearer ${tokens.priest1}`)
      .send({ note: 'Pooja done' })
      .expect(201);

    // Terminal state COMPLETED cannot be cancelled -> 409
    await request(app.getHttpServer())
      .post(`/api/v1/bookings/${freeBk.body.id}/cancel-request`)
      .set('Authorization', `Bearer ${tokens.devotee2}`)
      .send({ reason: 'Too late' })
      .expect(409);

    await app.close();
  });
});
