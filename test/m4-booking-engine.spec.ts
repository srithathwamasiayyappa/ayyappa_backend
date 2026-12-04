import 'reflect-metadata';
import * as request from 'supertest';
import { createM4TestApp } from './m4-prisma-mock';

describe('M4 Booking Engine (Atomic Capacity, Hold Expiry, Idempotency & M5 Boundary)', () => {
  it('enforces idempotency, prevents overbooking under concurrency, expires holds, and keeps paid bookings in preliminary state', async () => {
    const { app, tokens, state } = await createM4TestApp();

    const paidSvc = await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/pooja-services')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        categoryId: 1,
        name: 'Exclusive Neyyabhishekam',
        pricingModel: 'FIXED',
        basePriceInr: 501,
        requiresApproval: true,
        requiresGotram: true,
        status: 'PUBLISHED',
      })
      .expect(201);

    state.slots.push({
      id: 801,
      templeId: 1,
      serviceId: paidSvc.body.id,
      slotDate: new Date('2026-12-26T00:00:00.000Z'),
      startTime: '06:00',
      endTime: '06:30',
      startAt: new Date('2026-12-26T00:30:00.000Z'),
      endAt: new Date('2026-12-26T01:00:00.000Z'),
      bookingCapacity: 1,
      participantCapacity: 5,
      reservedBookings: 0,
      reservedParticipants: 0,
      confirmedBookings: 0,
      confirmedParticipants: 0,
      status: 'AVAILABLE',
    });

    // Expired hold on slot 801 should be released automatically
    state.bookings.push({
      id: 899,
      bookingReference: 'SA-PB-EXPIRED',
      idempotencyKey: 'expired-hold-1',
      userId: 11,
      templeId: 1,
      serviceId: paidSvc.body.id,
      slotId: 801,
      participantCount: 1,
      status: 'SLOT_HELD',
      paymentStatus: 'UNPAID_PENDING_M5',
      holdExpiresAt: new Date(Date.now() - 60_000),
    });
    state.slots[0].reservedBookings = 1;
    state.slots[0].reservedParticipants = 1;

    // Concurrent booking attempts (capacity = 1)
    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${tokens.devotee1}`)
        .send({
          templeId: 1,
          serviceId: paidSvc.body.id,
          slotId: 801,
          participantCount: 1,
          idempotencyKey: 'conc-key-1',
          participants: [{ fullName: 'Devotee One', gotram: 'Bharadwaja' }],
          termsAccepted: true,
        }),
      request(app.getHttpServer())
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${tokens.devotee2}`)
        .send({
          templeId: 1,
          serviceId: paidSvc.body.id,
          slotId: 801,
          participantCount: 1,
          idempotencyKey: 'conc-key-2',
          participants: [{ fullName: 'Devotee Two', gotram: 'Kashyapa' }],
          termsAccepted: true,
        }),
    ]);

    const codes = [r1.status, r2.status].sort();
    expect(codes).toEqual([201, 409]);

    const winner = r1.status === 201 ? r1.body : r2.body;
    expect(winner.status).toBe('REQUEST_SUBMITTED');
    expect(winner.paymentStatus).toBe('UNPAID_PENDING_M5');
    expect(Number(winner.totalAmountInr)).toBe(501);

    // Retry with same idempotencyKey returns existing booking without duplicating
    const winnerToken = r1.status === 201 ? tokens.devotee1 : tokens.devotee2;
    const retryRes = await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${winnerToken}`)
      .send({
        templeId: 1,
        serviceId: paidSvc.body.id,
        slotId: 801,
        participantCount: 1,
        idempotencyKey: winner.idempotencyKey,
        participants: [{ fullName: 'Retry Name', gotram: 'Bharadwaja' }],
        termsAccepted: true,
      })
      .expect(201);

    expect(retryRes.body.id).toBe(winner.id);

    await app.close();
  });
});
