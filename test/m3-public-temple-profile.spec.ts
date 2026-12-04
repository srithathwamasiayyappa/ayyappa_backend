import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { PrismaModule } from '../src/database/prisma.module';
import { PrismaService } from '../src/database/prisma.service';
import { SecurityModule } from '../src/common/security/security.module';
import { DharmaKarthaController } from '../src/modules/dharma-kartha/dharma-kartha.controller';
import { DharmaKarthaService } from '../src/modules/dharma-kartha/dharma-kartha.service';
import { DharmaKarthaM2Service } from '../src/modules/dharma-kartha/dharma-kartha-m2.service';

describe('M3 Complete Public Temple Profile Verification', () => {
  let app: INestApplication;

  const prismaMock = {
    temple: {
      findUnique: jest.fn(async () => ({
        id: 101,
        slug: 'sri-ayyappa-hyd',
        name: 'Sri Ayyappa Temple',
        status: 'PUBLISHED',
        facilitiesJson: JSON.stringify(['Parking', 'Drinking Water']),
        visitorInfoJson: JSON.stringify({ dressCode: 'Traditional' }),
      })),
    },
    templeTiming: {
      findMany: jest.fn(async () => [
        { id: 1, title: 'Morning Darshan', timeWindow: '05:00 AM - 12:00 PM', isSpecialHours: false },
        { id: 2, title: 'Mandalapooja Special', timeWindow: '03:00 AM - 01:00 PM', isSpecialHours: true },
      ]),
    },
    templeAnnouncement: {
      findMany: jest.fn(async () => [{ id: 1, title: 'Active Notice', content: 'Open', status: 'PUBLISHED' }]),
    },
    templeFaq: {
      findMany: jest.fn(async () => [{ id: 1, question: 'Dress code?', answer: 'Traditional', isPublished: true }]),
    },
    templeFestival: { findMany: jest.fn(async () => []) },
    templeEvent: { findMany: jest.fn(async () => []) },
    templeMedia: { findMany: jest.fn(async () => []) },
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PrismaModule, SecurityModule],
      controllers: [DharmaKarthaController],
      providers: [{ provide: DharmaKarthaService, useValue: {} }, DharmaKarthaM2Service],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('returns synchronized public profile with specialHours, facilities, announcements, and FAQs', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/dharma-kartha/public/temples/sri-ayyappa-hyd/full-profile')
      .expect(200);

    expect(res.body.temple.timings.length).toBe(1);
    expect(res.body.temple.specialHours.length).toBe(1);
    expect(res.body.temple.facilities).toEqual(['Parking', 'Drinking Water']);
    expect(res.body.temple.announcements.length).toBe(1);
    expect(res.body.temple.faqs.length).toBe(1);
    expect(res.body.temple.verificationDocuments).toBeUndefined();
  });
});
