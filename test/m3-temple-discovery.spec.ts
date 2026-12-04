import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { PrismaModule } from '../src/database/prisma.module';
import { PrismaService } from '../src/database/prisma.service';
import { SecurityModule } from '../src/common/security/security.module';
import { TemplesController } from '../src/modules/temples/temples.controller';
import { TemplesService, calculateHaversineKm } from '../src/modules/temples/temples.service';

describe('M3 Nearby Temple Discovery API & Haversine Verification', () => {
  let app: INestApplication;

  const fixtureTemples = [
    {
      id: 1,
      slug: 'hyd-ayyappa',
      name: 'Hyderabad Ayyappa Temple',
      primaryDeity: 'Lord Ayyappa',
      templeType: 'Main Temple',
      heroImageUrl: '/img/1.jpg',
      gopuramImageUrl: null,
      city: 'Hyderabad',
      district: 'Hyderabad',
      state: 'Telangana',
      address: 'Banjara Hills',
      latitude: 17.4156,
      longitude: 78.4347,
      status: 'PUBLISHED',
      isVerified: true,
      isFeatured: true,
      timings: [],
    },
    {
      id: 2,
      slug: 'sec-ayyappa',
      name: 'Secunderabad Ayyappa Temple',
      primaryDeity: 'Lord Ayyappa',
      templeType: 'Trust Mandir',
      heroImageUrl: '/img/2.jpg',
      gopuramImageUrl: null,
      city: 'Secunderabad',
      district: 'Hyderabad',
      state: 'Telangana',
      address: 'Trimulgherry',
      latitude: 17.475,
      longitude: 78.502,
      status: 'PUBLISHED',
      isVerified: true,
      isFeatured: false,
      timings: [],
    },
    {
      id: 3,
      slug: 'unapproved-temple',
      name: 'Pending Temple',
      primaryDeity: 'Lord Ayyappa',
      templeType: 'Main Temple',
      city: 'Hyderabad',
      district: 'Hyderabad',
      state: 'Telangana',
      latitude: 17.385,
      longitude: 78.4867,
      status: 'PENDING_APPROVAL',
      isVerified: false,
      isFeatured: false,
      timings: [],
    },
    {
      id: 4,
      slug: 'missing-coords',
      name: 'No Coords Temple',
      primaryDeity: 'Lord Shiva',
      templeType: 'Main Temple',
      city: 'Hyderabad',
      district: 'Hyderabad',
      state: 'Telangana',
      latitude: null,
      longitude: null,
      status: 'PUBLISHED',
      isVerified: true,
      isFeatured: false,
      timings: [],
    },
  ];

  const prismaMock = {
    temple: {
      findMany: jest.fn(async ({ where }: any) => {
        return fixtureTemples.filter((t) => {
          if (where.status && t.status !== where.status) return false;
          if (where.isVerified !== undefined && t.isVerified !== where.isVerified) return false;
          if (where.latitude?.not === null && (t.latitude === null || t.longitude === null)) return false;
          if (where.primaryDeity?.contains && !t.primaryDeity.toLowerCase().includes(where.primaryDeity.contains.toLowerCase())) return false;
          return true;
        });
      }),
    },
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PrismaModule, SecurityModule],
      controllers: [TemplesController],
      providers: [TemplesService],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('computes 0 km for identical coordinates and accurate straight-line Haversine distance', () => {
    expect(calculateHaversineKm(17.385, 78.4867, 17.385, 78.4867)).toBe(0);
    const dist = calculateHaversineKm(17.385, 78.4867, 17.4156, 78.4347);
    expect(dist).toBeGreaterThan(5);
    expect(dist).toBeLessThan(8);
  });

  it('rejects invalid coordinates and unsupported radius with 400 Bad Request', async () => {
    await request(app.getHttpServer()).get('/api/v1/temples/nearby?latitude=95&longitude=78').expect(400);
    await request(app.getHttpServer()).get('/api/v1/temples/nearby?latitude=17&longitude=200').expect(400);
    await request(app.getHttpServer()).get('/api/v1/temples/nearby?latitude=17&longitude=78&radiusKm=99').expect(400);
  });

  it('excludes unapproved/missing-coordinate temples, sorts nearest-first, and paginates after filtering', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/temples/nearby?latitude=17.4156&longitude=78.4347&radiusKm=25&page=1&limit=1')
      .expect(200);

    expect(res.body.distanceType).toBe('STRAIGHT_LINE_KM');
    expect(res.body.total).toBe(2);
    expect(res.body.data.length).toBe(1);
    expect(res.body.data[0].slug).toBe('hyd-ayyappa');
    expect(res.body.data[0].distanceKm).toBe(0);
    expect(res.body.data[0].verificationNotes).toBeUndefined();
  });
});
