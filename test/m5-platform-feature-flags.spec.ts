import 'reflect-metadata';
import * as request from 'supertest';
import { createM5TestApp } from './m5-prisma-mock';

describe('M5 Platform-Specific Feature Flags & Production Safety Defaults', () => {
  it('defaults payment flags to disabled, blocks payment instructions when disabled, and enforces per-platform gates', async () => {
    // Boot with default production-safe flags (enableFlags = false)
    const { app, tokens, state } = await createM5TestApp(false);

    const flags = await request(app.getHttpServer())
      .get('/api/v1/pooja-feature-flags')
      .expect(200);

    expect(flags.body.pooja_paid_booking_enabled).toBe(false);
    expect(flags.body.pooja_manual_payment_enabled).toBe(false);
    expect(flags.body.pooja_payment_ios_enabled).toBe(false);
    expect(flags.body.pooja_payment_android_enabled).toBe(false);
    expect(flags.body.pooja_payment_website_enabled).toBe(false);
    expect(flags.body.pooja_refunds_enabled).toBe(false);

    state.bookings.push({
      id: 1600,
      bookingReference: 'SA-PB-FLAG-1',
      idempotencyKey: 'flag-1600',
      userId: 10,
      templeId: 1,
      serviceId: 1,
      slotId: 1,
      isFreeService: false,
      totalAmountInr: 500,
      status: 'AWAITING_PAYMENT',
      paymentStatus: 'AWAITING_PAYMENT',
    });

    // Payment instructions blocked when disabled -> 403
    await request(app.getHttpServer())
      .get('/api/v1/bookings/1600/payment-instructions?platform=ios')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .expect(403);

    // Enable manual payment on website only, keep iOS disabled
    await request(app.getHttpServer())
      .patch('/api/v1/admin/pooja-feature-flags')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        pooja_paid_booking_enabled: true,
        pooja_manual_payment_enabled: true,
        pooja_payment_website_enabled: true,
        pooja_payment_ios_enabled: false,
      })
      .expect(200);

    // iOS remains blocked -> 403
    await request(app.getHttpServer())
      .get('/api/v1/bookings/1600/payment-instructions?platform=ios')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .expect(403);

    await app.close();
  });
});
