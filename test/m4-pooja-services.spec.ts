import 'reflect-metadata';
import * as request from 'supertest';
import { createM4TestApp } from './m4-prisma-mock';

describe('M4 Pooja Services CRUD, Public Filtering & Archive Protection', () => {
  it('allows DK to create, update, publish, and archives service if bookings exist; excludes draft/unapproved from public API', async () => {
    const { app, tokens, state } = await createM4TestApp();

    // 1. Create DRAFT service -> hidden from public catalogue
    const draftRes = await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/pooja-services')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        categoryId: 1,
        name: 'Draft Archana',
        pricingModel: 'FIXED',
        basePriceInr: 101,
        status: 'DRAFT',
      })
      .expect(201);

    const publicBefore = await request(app.getHttpServer())
      .get('/api/v1/temples/1/pooja-services')
      .expect(200);
    expect(publicBefore.body).toHaveLength(0);

    // 2. Publish service -> visible publicly
    await request(app.getHttpServer())
      .patch(`/api/v1/dharma-kartha/temples/1/pooja-services/${draftRes.body.id}`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({ status: 'PUBLISHED', name: 'Published Archana' })
      .expect(200);

    const publicAfter = await request(app.getHttpServer())
      .get('/api/v1/temples/1/pooja-services')
      .expect(200);
    expect(publicAfter.body).toHaveLength(1);
    expect(publicAfter.body[0].name).toBe('Published Archana');

    // 3. Unapproved temple (#3) returns 404 on public pooja listing
    await request(app.getHttpServer())
      .get('/api/v1/temples/3/pooja-services')
      .expect(404);

    // 4. Delete service without bookings -> hard deleted
    const delRes = await request(app.getHttpServer())
      .delete(`/api/v1/dharma-kartha/temples/1/pooja-services/${draftRes.body.id}`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .expect(200);
    expect(delRes.body.action).toBe('DELETED');

    // 5. Create another service & attach a booking -> delete archives instead of hard delete
    const svc2 = await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/pooja-services')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        categoryId: 1,
        name: 'Booked Abhishekam',
        pricingModel: 'FREE',
        status: 'PUBLISHED',
      })
      .expect(201);

    state.bookings.push({
      id: 999,
      bookingReference: 'SA-PB-TEST-1',
      idempotencyKey: 'k-999',
      userId: 10,
      templeId: 1,
      serviceId: svc2.body.id,
      slotId: 1,
      status: 'REQUEST_SUBMITTED',
      paymentStatus: 'NOT_REQUIRED',
    });

    const archiveRes = await request(app.getHttpServer())
      .delete(`/api/v1/dharma-kartha/temples/1/pooja-services/${svc2.body.id}`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .expect(200);
    expect(archiveRes.body.action).toBe('ARCHIVED');
    expect(archiveRes.body.service.status).toBe('ARCHIVED');

    await app.close();
  });
});
