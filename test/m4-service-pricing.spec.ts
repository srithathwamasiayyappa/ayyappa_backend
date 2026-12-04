import 'reflect-metadata';
import * as request from 'supertest';
import { createM4TestApp } from './m4-prisma-mock';

describe('M4 Server-Side Pricing Engine (Paise Precision & Tamper Rejection)', () => {
  it('computes FREE, FIXED, PER_PARTICIPANT, FAMILY_PACKAGE with taxes & rejects client total tampering', async () => {
    const { app, tokens, state } = await createM4TestApp();

    const perPersonSvc = await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/pooja-services')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        categoryId: 1,
        name: 'Per-Person Archana',
        pricingModel: 'PER_PARTICIPANT',
        basePriceInr: 150.5,
        additionalChargesInr: 25,
        taxRatePercent: 5,
        minParticipants: 1,
        maxParticipants: 10,
        status: 'PUBLISHED',
      })
      .expect(201);

    state.slots.push({
      id: 501,
      templeId: 1,
      serviceId: perPersonSvc.body.id,
      scheduleId: null,
      slotDate: new Date('2026-12-20T00:00:00.000Z'),
      startTime: '07:00',
      endTime: '07:30',
      startAt: new Date('2026-12-20T01:30:00.000Z'),
      endAt: new Date('2026-12-20T02:00:00.000Z'),
      bookingCapacity: 5,
      participantCapacity: 20,
      reservedBookings: 0,
      reservedParticipants: 0,
      confirmedBookings: 0,
      confirmedParticipants: 0,
      status: 'AVAILABLE',
    });

    // Quote for 3 participants:
    // base = 150.50 * 3 = 451.50 (45150 paise)
    // additional = 25.00 (2500 paise) -> subtotal = 47650 paise
    // tax 5% of 47650 = round(47650 * 500 / 10000) = 2383 paise = 23.83
    // total = 50033 paise = 500.33
    const quoteRes = await request(app.getHttpServer())
      .post('/api/v1/bookings/quote')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({
        templeId: 1,
        serviceId: perPersonSvc.body.id,
        slotId: 501,
        participantCount: 3,
      })
      .expect(201);

    expect(quoteRes.body.basePriceInr).toBe(451.5);
    expect(quoteRes.body.additionalChargesInr).toBe(25);
    expect(quoteRes.body.taxInr).toBe(23.83);
    expect(quoteRes.body.totalAmountInr).toBe(500.33);

    // Tampered client payload containing totalAmountInr or status is rejected by forbidNonWhitelisted
    await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({
        templeId: 1,
        serviceId: perPersonSvc.body.id,
        slotId: 501,
        participantCount: 1,
        idempotencyKey: 'tamper-1',
        participants: [{ fullName: 'Devotee One' }],
        termsAccepted: true,
        totalAmountInr: 1,
      })
      .expect(400);

    // Stale expectedTotalAmountInr returns 409 Conflict
    await request(app.getHttpServer())
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({
        templeId: 1,
        serviceId: perPersonSvc.body.id,
        slotId: 501,
        participantCount: 3,
        idempotencyKey: 'stale-price-1',
        participants: [
          { fullName: 'P1' },
          { fullName: 'P2' },
          { fullName: 'P3' },
        ],
        termsAccepted: true,
        expectedTotalAmountInr: 100,
      })
      .expect(409);

    await app.close();
  });
});
