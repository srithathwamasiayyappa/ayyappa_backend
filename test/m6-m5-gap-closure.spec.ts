import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import * as request from 'supertest';
import { createM5TestApp } from './m5-prisma-mock';

describe('M6 Verification of M5 Gap Closure (5-Language Coverage & Default Safety Flags)', () => {
  it('verifies M5/M6 translation dictionary covers all 5 languages and payment flags default to false', async () => {
    const i18nPath = path.resolve(
      __dirname,
      '../../mobile/src/features/pooja/i18n/poojaOperationsTranslations.ts',
    );
    const content = fs.readFileSync(i18nPath, 'utf8');
    expect(content).toContain('en:');
    expect(content).toContain('te:');
    expect(content).toContain('hi:');
    expect(content).toContain('ta:');
    expect(content).toContain('kn:');

    const { app } = await createM5TestApp(false);
    const flags = await request(app.getHttpServer())
      .get('/api/v1/pooja-feature-flags')
      .expect(200);

    expect(flags.body.pooja_paid_booking_enabled).toBe(false);
    expect(flags.body.pooja_manual_payment_enabled).toBe(false);
    expect(flags.body.product_paid_reservation_enabled).toBe(false);
    expect(flags.body.event_paid_registration_enabled).toBe(false);
    expect(flags.body.public_reviews_enabled).toBe(false);

    await app.close();
  });
});
