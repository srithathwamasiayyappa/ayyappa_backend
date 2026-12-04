import 'reflect-metadata';
import * as request from 'supertest';
import { createM6TestApp } from './m6-prisma-mock';

describe('M6 Product Reservations, Atomic Stock Concurrency & Paid Gate', () => {
  it('prevents overselling under concurrency, enforces paid reservation gate, and completes pickup', async () => {
    const { app, tokens } = await createM6TestApp();

    const freeProd = await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/products')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        categoryId: 1,
        name: 'Free Vibhuti Packet',
        pricingModel: 'FREE',
        initialStock: 1,
        maxQuantityPerDevotee: 2,
        status: 'PUBLISHED',
      })
      .expect(201);

    const paidProd = await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/products')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        categoryId: 2,
        name: 'Irumudi Kit',
        pricingModel: 'FIXED',
        priceInr: 350,
        initialStock: 10,
        status: 'PUBLISHED',
      })
      .expect(201);

    // Paid product reservation blocked when product_paid_reservation_enabled = false -> 403
    await request(app.getHttpServer())
      .post('/api/v1/product-reservations')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({
        templeId: 1,
        productId: paidProd.body.id,
        quantity: 1,
        idempotencyKey: 'paid-prd-1',
        pickupDate: '2026-12-30',
      })
      .expect(403);

    // Concurrent reservation on stock = 1 -> only 1 succeeds (201), other gets 409
    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/product-reservations')
        .set('Authorization', `Bearer ${tokens.devotee1}`)
        .send({
          templeId: 1,
          productId: freeProd.body.id,
          quantity: 1,
          idempotencyKey: 'conc-prd-1',
          pickupDate: '2026-12-30',
        }),
      request(app.getHttpServer())
        .post('/api/v1/product-reservations')
        .set('Authorization', `Bearer ${tokens.devotee2}`)
        .send({
          templeId: 1,
          productId: freeProd.body.id,
          quantity: 1,
          idempotencyKey: 'conc-prd-2',
          pickupDate: '2026-12-30',
        }),
    ]);

    expect([r1.status, r2.status].sort()).toEqual([201, 409]);

    const winner = r1.status === 201 ? r1.body : r2.body;
    expect(winner.status).toBe('CONFIRMED');

    // DK marks collected
    const col = await request(app.getHttpServer())
      .patch(`/api/v1/dharma-kartha/temples/1/product-reservations/${winner.id}`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({ status: 'COLLECTED' })
      .expect(200);
    expect(col.body.status).toBe('COLLECTED');

    await app.close();
  });
});
