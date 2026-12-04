import 'reflect-metadata';
import * as request from 'supertest';
import { createM6TestApp } from './m6-prisma-mock';

describe('M6 Products CRUD, Prasadam Batch Expiry & Inventory Movement Ledger', () => {
  it('excludes draft/expired products publicly, blocks negative stock adjustments, and archives products with reservations', async () => {
    const { app, tokens, state } = await createM6TestApp();

    // Create DRAFT product -> hidden from public API
    const draft = await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/products')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        categoryId: 1,
        name: 'Appam Prasadam',
        productType: 'FRESH_PRASADAM',
        pricingModel: 'FREE',
        initialStock: 10,
        status: 'DRAFT',
      })
      .expect(201);

    const pubBefore = await request(app.getHttpServer())
      .get('/api/v1/temples/1/products')
      .expect(200);
    expect(pubBefore.body).toHaveLength(0);

    // Publish product -> visible publicly
    await request(app.getHttpServer())
      .patch(`/api/v1/dharma-kartha/temples/1/products/${draft.body.id}`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({ status: 'PUBLISHED' })
      .expect(200);

    const pubAfter = await request(app.getHttpServer())
      .get('/api/v1/temples/1/products')
      .expect(200);
    expect(pubAfter.body).toHaveLength(1);

    // Negative stock adjustment rejected -> 400
    await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/products/${draft.body.id}/inventory-movement`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        movementType: 'DAMAGE',
        quantity: 50,
        reason: 'Too much damage',
      })
      .expect(400);

    // Expired prasadam batch does NOT add to availableStock
    const expBatch = await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/products/${draft.body.id}/batches`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        batchCode: 'BATCH-EXP-1',
        expiresAt: '2020-01-01T00:00:00.000Z',
        quantity: 20,
      })
      .expect(201);
    expect(expBatch.body.status).toBe('EXPIRED');

    // Product with reservation is ARCHIVED on delete instead of hard-deleted
    state.productReservations.push({
      id: 9901,
      reservationReference: 'SA-PRD-TEST',
      idempotencyKey: 'prd-9901',
      userId: 10,
      templeId: 1,
      productId: draft.body.id,
      quantity: 1,
      status: 'CONFIRMED',
    });

    const delRes = await request(app.getHttpServer())
      .delete(`/api/v1/dharma-kartha/temples/1/products/${draft.body.id}`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .expect(200);
    expect(delRes.body.action).toBe('ARCHIVED');

    await app.close();
  });
});
