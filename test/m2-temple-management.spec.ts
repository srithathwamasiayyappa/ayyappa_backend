import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { PrismaModule } from '../src/database/prisma.module';
import { PrismaService } from '../src/database/prisma.service';
import { SecurityModule } from '../src/common/security/security.module';
import { TokenService } from '../src/common/security/token.service';
import { DharmaKarthaController } from '../src/modules/dharma-kartha/dharma-kartha.controller';
import { DharmaKarthaService } from '../src/modules/dharma-kartha/dharma-kartha.service';
import { DharmaKarthaM2Service } from '../src/modules/dharma-kartha/dharma-kartha-m2.service';

function createM2PrismaMock() {
  let nextId = 1;
  const users = new Map<number, any>([
    [
      20,
      {
        id: 20,
        phoneNumber: '9000000020',
        fullName: 'Owner DK',
        isDeleted: false,
        isSuspended: false,
        dharmaKarthaStatus: 'APPROVED',
        preferredLang: 'en',
        userRoles: [{ role: { code: 'DEVOTEE' } }, { role: { code: 'DHARMA_KARTHA' } }],
      },
    ],
    [
      21,
      {
        id: 21,
        phoneNumber: '9000000021',
        fullName: 'Staff User',
        isDeleted: false,
        isSuspended: false,
        dharmaKarthaStatus: 'APPROVED',
        preferredLang: 'en',
        userRoles: [{ role: { code: 'DEVOTEE' } }, { role: { code: 'DHARMA_KARTHA' } }],
      },
    ],
    [
      30,
      {
        id: 30,
        phoneNumber: '9000000030',
        fullName: 'Rejected DK',
        isDeleted: false,
        isSuspended: false,
        dharmaKarthaStatus: 'REJECTED',
        preferredLang: 'en',
        userRoles: [{ role: { code: 'DEVOTEE' } }, { role: { code: 'DHARMA_KARTHA' } }],
      },
    ],
  ]);

  const temples = new Map<number, any>([
    [
      101,
      {
        id: 101,
        slug: 'sri-ayyappa-temple-hyd',
        name: 'Sri Ayyappa Temple',
        status: 'PUBLISHED',
        facilitiesJson: null,
        visitorInfoJson: null,
      },
    ],
  ]);

  const memberships = new Map<string, any>([
    ['20:101', { id: 1, userId: 20, templeId: 101, role: 'OWNER', status: 'APPROVED' }],
    ['30:101', { id: 2, userId: 30, templeId: 101, role: 'OWNER', status: 'APPROVED' }],
  ]);

  const userSessions = new Map<string, any>();
  const announcements: any[] = [];
  const faqs: any[] = [];
  const timings: any[] = [];

  return {
    $queryRaw: jest.fn().mockResolvedValue([{ '1': 1 }]),
    appUser: {
      findUnique: jest.fn(async ({ where }: any) => users.get(where.id) || null),
      findFirst: jest.fn(async ({ where }: any) => {
        for (const cond of where?.OR || []) {
          for (const u of users.values()) {
            if (cond.phoneNumber && u.phoneNumber === cond.phoneNumber) return u;
          }
        }
        return null;
      }),
    },
    role: {
      findUnique: jest.fn(async ({ where }: any) => ({ id: 99, code: where.code })),
    },
    userRole: {
      upsert: jest.fn(async () => ({})),
    },
    userSession: {
      create: jest.fn(async ({ data }: any) => {
        const rec = { ...data, revokedAt: null, user: users.get(data.userId) };
        userSessions.set(data.id, rec);
        return rec;
      }),
      findUnique: jest.fn(async ({ where }: any) => userSessions.get(where.id) || null),
    },
    temple: {
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.id) return temples.get(where.id) || null;
        for (const t of temples.values()) {
          if (t.slug === where.slug) return t;
        }
        return null;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const t = temples.get(where.id);
        const updated = { ...t, ...data };
        temples.set(where.id, updated);
        return updated;
      }),
    },
    templeMembership: {
      findUnique: jest.fn(async ({ where }: any) => {
        const k = where?.userId_templeId;
        return k ? memberships.get(`${k.userId}:${k.templeId}`) || null : null;
      }),
      findMany: jest.fn(async ({ where }: any) =>
        Array.from(memberships.values())
          .filter((m) => m.templeId === where.templeId)
          .map((m) => ({ ...m, user: users.get(m.userId) })),
      ),
      findFirst: jest.fn(async ({ where }: any) =>
        Array.from(memberships.values()).find(
          (m) => m.id === where.id && m.templeId === where.templeId,
        ) || null,
      ),
      upsert: jest.fn(async ({ where, update, create }: any) => {
        const key = `${where.userId_templeId.userId}:${where.userId_templeId.templeId}`;
        const existing = memberships.get(key);
        const rec = existing ? { ...existing, ...update } : { id: nextId++, ...create };
        memberships.set(key, rec);
        return rec;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        for (const [k, m] of memberships.entries()) {
          if (m.id === where.id) {
            const updated = { ...m, ...data };
            memberships.set(k, updated);
            return updated;
          }
        }
        return null;
      }),
    },
    templeAnnouncement: {
      findMany: jest.fn(async ({ where }: any) =>
        announcements.filter((a) => a.templeId === where.templeId && (!where.status || a.status === where.status)),
      ),
      findFirst: jest.fn(async ({ where }: any) =>
        announcements.find((a) => a.id === where.id && a.templeId === where.templeId) || null,
      ),
      create: jest.fn(async ({ data }: any) => {
        const rec = { id: nextId++, createdAt: new Date(), ...data };
        announcements.push(rec);
        return rec;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = announcements.findIndex((a) => a.id === where.id);
        announcements[idx] = { ...announcements[idx], ...data };
        return announcements[idx];
      }),
      delete: jest.fn(async ({ where }: any) => {
        const idx = announcements.findIndex((a) => a.id === where.id);
        if (idx >= 0) announcements.splice(idx, 1);
        return {};
      }),
    },
    templeFaq: {
      findMany: jest.fn(async ({ where }: any) =>
        faqs.filter((f) => f.templeId === where.templeId && (where.isPublished === undefined || f.isPublished === where.isPublished)),
      ),
      findFirst: jest.fn(async ({ where }: any) =>
        faqs.find((f) => f.id === where.id && f.templeId === where.templeId) || null,
      ),
      create: jest.fn(async ({ data }: any) => {
        const rec = { id: nextId++, ...data };
        faqs.push(rec);
        return rec;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = faqs.findIndex((f) => f.id === where.id);
        faqs[idx] = { ...faqs[idx], ...data };
        return faqs[idx];
      }),
      delete: jest.fn(async ({ where }: any) => {
        const idx = faqs.findIndex((f) => f.id === where.id);
        if (idx >= 0) faqs.splice(idx, 1);
        return {};
      }),
    },
    templeTiming: {
      findMany: jest.fn(async () => timings),
    },
    templeFestival: { findMany: jest.fn(async () => []) },
    templeEvent: { findMany: jest.fn(async () => []) },
    templeMedia: { findMany: jest.fn(async () => []) },
  };
}

describe('M2 Temple Management, Staff Permissions & Public Sync (Supertest)', () => {
  let app: INestApplication;
  let tokenService: TokenService;
  let prisma: ReturnType<typeof createM2PrismaMock>;

  beforeAll(async () => {
    prisma = createM2PrismaMock();
    const moduleRef = await Test.createTestingModule({
      imports: [PrismaModule, SecurityModule],
      controllers: [DharmaKarthaController],
      providers: [
        { provide: DharmaKarthaService, useValue: {} },
        DharmaKarthaM2Service,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    tokenService = moduleRef.get(TokenService);
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('supports Announcements, FAQs, Facilities/Visitor Info CRUD and public full-profile sync', async () => {
    const owner = await tokenService.issueUserSession(20, ['DEVOTEE', 'DHARMA_KARTHA']);

    const ann = await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/101/announcements')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Mandala Pooja Notice', content: 'Opens at 3 AM', priority: 'IMPORTANT' })
      .expect(201);
    expect(ann.body.announcement.title).toBe('Mandala Pooja Notice');

    await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/101/faqs')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ question: 'Is parking available?', answer: 'Yes, free parking.' })
      .expect(201);

    await request(app.getHttpServer())
      .patch('/api/v1/dharma-kartha/temples/101/facilities-visitor-info')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ facilities: ['Parking', 'Annadanam'], visitorInfo: { dressCode: 'Traditional' } })
      .expect(200);

    // Public full-profile sync without auth
    const pub = await request(app.getHttpServer())
      .get('/api/v1/dharma-kartha/public/temples/sri-ayyappa-temple-hyd/full-profile')
      .expect(200);
    expect(pub.body.temple.announcements.length).toBe(1);
    expect(pub.body.temple.faqs.length).toBe(1);
    expect(pub.body.temple.facilities).toEqual(['Parking', 'Annadanam']);
    expect(pub.body.temple.visitorInfo.dressCode).toBe('Traditional');
  });

  it('enforces staff permission hierarchy, revocation, cross-temple BOLA, and rejected DK block', async () => {
    const owner = await tokenService.issueUserSession(20, ['DEVOTEE', 'DHARMA_KARTHA']);
    const staff = await tokenService.issueUserSession(21, ['DEVOTEE', 'DHARMA_KARTHA']);
    const rejected = await tokenService.issueUserSession(30, ['DEVOTEE', 'DHARMA_KARTHA']);

    // Owner assigns user 21 as EDITOR
    const added = await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/101/staff')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ phoneNumber: '9000000021', role: 'EDITOR' })
      .expect(201);
    const membershipId = added.body.membership.id;

    // EDITOR can create FAQ, but CANNOT manage staff
    await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/101/faqs')
      .set('Authorization', `Bearer ${staff.accessToken}`)
      .send({ question: 'Shoe stand?', answer: 'Available near east gate.' })
      .expect(201);
    await request(app.getHttpServer())
      .get('/api/v1/dharma-kartha/temples/101/staff')
      .set('Authorization', `Bearer ${staff.accessToken}`)
      .expect(403);

    // Owner revokes staff -> revoked staff loses access immediately
    await request(app.getHttpServer())
      .delete(`/api/v1/dharma-kartha/temples/101/staff/${membershipId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/101/faqs')
      .set('Authorization', `Bearer ${staff.accessToken}`)
      .send({ question: 'After revoke', answer: 'Should fail' })
      .expect(403);

    // Cross-temple BOLA blocked
    await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/999/announcements')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ title: 'Hack', content: 'Other temple' })
      .expect(403);

    // Rejected DK blocked
    await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/101/announcements')
      .set('Authorization', `Bearer ${rejected.accessToken}`)
      .send({ title: 'Rejected', content: 'Should fail' })
      .expect(403);
  });
});
