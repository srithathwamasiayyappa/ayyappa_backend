import 'reflect-metadata';
import * as request from 'supertest';
import { createM6TestApp } from './m6-prisma-mock';

describe('M6 Staff Permissions, Owner Protection & Overlapping Shift Prevention', () => {
  it('blocks removing last OWNER and rejects overlapping staff schedules', async () => {
    const { app, tokens } = await createM6TestApp();

    // Cannot revoke last OWNER (membership #1) -> 409
    await request(app.getHttpServer())
      .patch('/api/v1/dharma-kartha/temples/1/staff/1')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({ status: 'REVOKED' })
      .expect(409);

    // Assign granular permissions to membership #4 (editor1)
    const upd = await request(app.getHttpServer())
      .patch('/api/v1/dharma-kartha/temples/1/staff/4')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({ permissions: ['CONTENT_EDITOR', 'INVENTORY_OPERATOR'] })
      .expect(200);
    expect(upd.body.permissionsJson).toContain('INVENTORY_OPERATOR');

    // Create shift 06:00 - 10:00 for priest membership #2
    await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/staff-schedules')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        membershipId: 2,
        scheduleDate: '2026-12-30',
        startTime: '06:00',
        endTime: '10:00',
        scheduleType: 'SHIFT',
      })
      .expect(201);

    // Overlapping shift 08:00 - 12:00 rejected -> 409
    await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/staff-schedules')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        membershipId: 2,
        scheduleDate: '2026-12-30',
        startTime: '08:00',
        endTime: '12:00',
        scheduleType: 'SHIFT',
      })
      .expect(409);

    await app.close();
  });
});
