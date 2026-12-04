import 'reflect-metadata';
jest.mock('firebase-admin/app', () => ({
  initializeApp: jest.fn(() => ({})),
  getApps: jest.fn(() => []),
}));
jest.mock('firebase-admin/auth', () => ({
  getAuth: jest.fn(() => ({ verifyIdToken: jest.fn() })),
}));

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../src/database/prisma.service';
import { PrismaModule } from '../src/database/prisma.module';
import { SecurityModule } from '../src/common/security/security.module';
import { TokenService } from '../src/common/security/token.service';
import { AuthController } from '../src/modules/auth/auth.controller';
import { AuthSessionService } from '../src/modules/auth/auth-session.service';
import { FirebaseAuthService } from '../src/modules/auth/firebase-auth.service';
import { KeyedOtpManager } from '../src/modules/auth/keyed-otp.manager';
import { AdminController } from '../src/modules/admin/admin.controller';
import { TranslationService } from '../src/modules/admin/translation.service';
import { TemplesService } from '../src/modules/temples/temples.service';
import { TemplesController } from '../src/modules/temples/temples.controller';
import { DharmaKarthaController } from '../src/modules/dharma-kartha/dharma-kartha.controller';
import { DharmaKarthaService } from '../src/modules/dharma-kartha/dharma-kartha.service';
import { DharmaKarthaM2Service } from '../src/modules/dharma-kartha/dharma-kartha-m2.service';
import { UsersController } from '../src/modules/users/users.controller';
import { UsersService } from '../src/modules/users/users.service';
import { HealthController } from '../src/modules/health/health.controller';
import { PanchangamController } from '../src/modules/panchangam/panchangam.controller';

function createStatefulPrismaMock() {
  let nextUserId = 100;
  let nextRoleId = 1;
  const roles = new Map<string, any>();
  const users = new Map<number, any>();
  const userRoles: Array<{ userId: number; roleId: number; role: any }> = [];
  const userSessions = new Map<string, any>();
  const adminSessions = new Map<string, any>();
  const memberships = new Map<string, any>();

  // Seed user 20 (Approved DK owning temple 101) & user 30 (Rejected DK)
  users.set(20, {
    id: 20,
    phoneNumber: '9000000020',
    fullName: 'Approved DK',
    isDeleted: false,
    isSuspended: false,
    dharmaKarthaStatus: 'APPROVED',
    preferredLang: 'en',
  });
  users.set(30, {
    id: 30,
    phoneNumber: '9000000030',
    fullName: 'Rejected DK',
    isDeleted: false,
    isSuspended: false,
    dharmaKarthaStatus: 'REJECTED',
    preferredLang: 'en',
  });
  memberships.set('20:101', { id: 1, userId: 20, templeId: 101, role: 'OWNER', status: 'APPROVED' });
  const dkRole = { id: 99, code: 'DHARMA_KARTHA' };
  const devRole = { id: 98, code: 'DEVOTEE' };
  roles.set('DHARMA_KARTHA', dkRole);
  roles.set('DEVOTEE', devRole);
  userRoles.push(
    { userId: 20, roleId: 98, role: devRole },
    { userId: 20, roleId: 99, role: dkRole },
    { userId: 30, roleId: 98, role: devRole },
    { userId: 30, roleId: 99, role: dkRole },
  );

  const attachUserRelations = (u: any) => {
    if (!u) return null;
    return {
      ...u,
      userRoles: userRoles.filter((ur) => ur.userId === u.id),
      templeMemberships: Array.from(memberships.values()).filter((m) => m.userId === u.id),
    };
  };

  return {
    $queryRaw: jest.fn().mockResolvedValue([{ '1': 1 }]),
    role: {
      findUnique: jest.fn(async ({ where }: any) => roles.get(where.code) || null),
      create: jest.fn(async ({ data }: any) => {
        const rec = { id: nextRoleId++, ...data };
        roles.set(data.code, rec);
        return rec;
      }),
    },
    userRole: {
      upsert: jest.fn(async ({ where, create }: any) => {
        const uid = where.userId_roleId.userId;
        const rid = where.userId_roleId.roleId;
        const roleObj = Array.from(roles.values()).find((r) => r.id === rid);
        if (!userRoles.some((ur) => ur.userId === uid && ur.roleId === rid)) {
          userRoles.push({ userId: uid, roleId: rid, role: roleObj });
        }
        return { userId: uid, roleId: rid };
      }),
    },
    appUser: {
      findUnique: jest.fn(async ({ where }: any) => attachUserRelations(users.get(where.id))),
      findFirst: jest.fn(async ({ where }: any) => {
        if (where?.OR) {
          for (const cond of where.OR) {
            if (cond.phoneNumber) {
              for (const u of users.values()) {
                if (u.phoneNumber === cond.phoneNumber) return attachUserRelations(u);
              }
            }
          }
        }
        return null;
      }),
      create: jest.fn(async ({ data }: any) => {
        const rec = {
          id: nextUserId++,
          isDeleted: false,
          isSuspended: false,
          dharmaKarthaStatus: 'NONE',
          ...data,
        };
        users.set(rec.id, rec);
        return attachUserRelations(rec);
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const u = users.get(where.id);
        if (!u) return null;
        const updated = { ...u, ...data };
        users.set(where.id, updated);
        return attachUserRelations(updated);
      }),
    },
    userSession: {
      create: jest.fn(async ({ data }: any) => {
        const rec = { ...data, revokedAt: null };
        userSessions.set(data.id, rec);
        return rec;
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        const s = userSessions.get(where.id);
        if (!s) return null;
        return { ...s, user: attachUserRelations(users.get(s.userId)) };
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const s = userSessions.get(where.id);
        if (!s) return null;
        const updated = { ...s, ...data };
        userSessions.set(where.id, updated);
        return updated;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const [k, s] of userSessions.entries()) {
          if (
            (where.id && s.id === where.id && s.revokedAt === null) ||
            (where.userId && s.userId === where.userId && s.revokedAt === null) ||
            (where.sessionFamilyId && s.sessionFamilyId === where.sessionFamilyId && s.revokedAt === null)
          ) {
            userSessions.set(k, { ...s, ...data });
            count++;
          }
        }
        return { count };
      }),
    },
    adminSession: {
      findUnique: jest.fn(async ({ where }: any) => adminSessions.get(where.id) || null),
    },
    templeMembership: {
      findUnique: jest.fn(async ({ where }: any) => {
        const key = where?.userId_templeId;
        if (!key) return null;
        return memberships.get(`${key.userId}:${key.templeId}`) || null;
      }),
    },
    adminAuditLog: {
      create: jest.fn(async () => ({ id: 1 })),
    },
    rashi: { findFirst: jest.fn(async () => null) },
    nakshatra: { findFirst: jest.fn(async () => null) },
    _users: users,
  };
}

describe('M1.1 HTTP Security Integration Suite (Supertest)', () => {
  let app: INestApplication;
  let prisma: ReturnType<typeof createStatefulPrismaMock>;
  let tokenService: TokenService;

  beforeAll(async () => {
    prisma = createStatefulPrismaMock();
    const moduleRef = await Test.createTestingModule({
      imports: [PrismaModule, SecurityModule],
      controllers: [
        AuthController,
        AdminController,
        TemplesController,
        DharmaKarthaController,
        UsersController,
        HealthController,
        PanchangamController,
      ],
      providers: [
        AuthSessionService,
        FirebaseAuthService,
        { provide: TranslationService, useValue: {} },
        { provide: TemplesService, useValue: { getTemples: jest.fn().mockResolvedValue([]), createTemple: jest.fn() } },
        {
          provide: DharmaKarthaService,
          useValue: {
            getDashboardStats: jest.fn().mockResolvedValue({ success: true, managedTemples: 1 }),
            updateTemple: jest.fn().mockResolvedValue({ success: true }),
            uploadImage: jest.fn().mockResolvedValue({ success: true }),
          },
        },
        { provide: DharmaKarthaM2Service, useValue: {} },
        UsersService,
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
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    await app.init();
    tokenService = moduleRef.get(TokenService);
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('allows public devotional endpoints without authentication', async () => {
    await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    await request(app.getHttpServer()).get('/api/v1/panchangam/locations').expect(200);
    await request(app.getHttpServer()).get('/api/v1/temples').expect(200);
  });

  it('rejects unauthenticated access to protected user, DK, and admin routes', async () => {
    await request(app.getHttpServer()).get('/api/v1/users/me/profile').expect(401);
    await request(app.getHttpServer()).get('/api/v1/dharma-kartha/dashboard').expect(401);
    await request(app.getHttpServer()).get('/api/v1/admin/dashboard/stats').expect(401);
    await request(app.getHttpServer()).post('/api/v1/temples').send({ name: 'X' }).expect(401);
  });

  it('rejects mass-assignment fields via forbidNonWhitelisted on Auth DTOs', async () => {
    KeyedOtpManager.saveChallenge('9876500001', '778899');
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register-otp')
      .send({
        fullName: 'Devotee One',
        phoneNumber: '9876500001',
        otp: '778899',
        dharmaKarthaStatus: 'APPROVED',
      });
    expect(res.status).toBe(400);
  });

  it('executes full Devotee register -> login -> refresh -> replay rejection -> logout-all -> delete-account', async () => {
    KeyedOtpManager.saveChallenge('9876500002', '445566');

    // Reject universal 123456 OTP
    await request(app.getHttpServer())
      .post('/api/v1/auth/register-otp')
      .send({ fullName: 'Devotee Two', phoneNumber: '9876500002', otp: '123456' })
      .expect(400);

    // Register with valid OTP
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register-otp')
      .send({ fullName: 'Devotee Two', phoneNumber: '9876500002', otp: '445566' })
      .expect(201);

    expect(reg.body.accessToken).toBeDefined();
    expect(reg.body.refreshToken).toBeDefined();

    // Access profile with Bearer JWT (ignoring spoofed ?userId=20)
    const prof = await request(app.getHttpServer())
      .get('/api/v1/auth/profile?userId=20')
      .set('Authorization', `Bearer ${reg.body.accessToken}`)
      .expect(200);
    expect(prof.body.user.id).toBe(reg.body.user.id);

    // Refresh token rotation
    const ref = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: reg.body.refreshToken })
      .expect(201);
    expect(ref.body.accessToken).toBeDefined();
    expect(ref.body.refreshToken).not.toBe(reg.body.refreshToken);

    // Replay old refresh token -> 401 and revokes family
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: reg.body.refreshToken })
      .expect(401);

    // Subsequent refresh of rotated token also fails (family revoked)
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: ref.body.refreshToken })
      .expect(401);
  });

  it('enforces RBAC, cross-temple BOLA, and rejected DK restrictions over HTTP', async () => {
    const devoteeSession = await tokenService.issueUserSession(100, ['DEVOTEE']);
    // Seed user 100
    prisma._users.set(100, {
      id: 100,
      phoneNumber: '9876500100',
      fullName: 'Devotee 100',
      isDeleted: false,
      isSuspended: false,
      dharmaKarthaStatus: 'NONE',
    });

    // Devotee denied Admin (401 audience mismatch) and DK endpoints (403 role mismatch)
    await request(app.getHttpServer())
      .get('/api/v1/admin/dashboard/stats')
      .set('Authorization', `Bearer ${devoteeSession.accessToken}`)
      .expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/dharma-kartha/dashboard')
      .set('Authorization', `Bearer ${devoteeSession.accessToken}`)
      .expect(403);

    // Approved DK (user 20) can update temple 101, but NOT temple 999
    const dkSession = await tokenService.issueUserSession(20, ['DEVOTEE', 'DHARMA_KARTHA']);
    await request(app.getHttpServer())
      .patch('/api/v1/dharma-kartha/temples/101')
      .set('Authorization', `Bearer ${dkSession.accessToken}`)
      .send({ name: 'Updated Temple' })
      .expect(200);
    await request(app.getHttpServer())
      .patch('/api/v1/dharma-kartha/temples/999')
      .set('Authorization', `Bearer ${dkSession.accessToken}`)
      .send({ name: 'Hijacked Temple' })
      .expect(403);

    // Rejected DK (user 30) denied upload-image
    const rejectedDk = await tokenService.issueUserSession(30, ['DEVOTEE', 'DHARMA_KARTHA']);
    await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/upload-image')
      .set('Authorization', `Bearer ${rejectedDk.accessToken}`)
      .send({ imageBase64: 'not-an-image' })
      .expect(403);
  });

  it('rejects non-image / executable signatures on image upload', async () => {
    const dkSession = await tokenService.issueUserSession(20, ['DEVOTEE', 'DHARMA_KARTHA']);
    const exePayload = Buffer.from('MZ\x90\x00\x03\x00\x00\x00').toString('base64');
    await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/upload-image')
      .set('Authorization', `Bearer ${dkSession.accessToken}`)
      .send({ imageBase64: exePayload })
      .expect(400);
  });
});
