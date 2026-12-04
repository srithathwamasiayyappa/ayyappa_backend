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

describe('M2 Gap Closure: Private Verification Docs, Resubmission & Staff Safeguards', () => {
  let app: INestApplication;
  let tokenService: TokenService;
  const docs: any[] = [];
  const memberships = new Map<string, any>([
    ['20:101', { id: 1, userId: 20, templeId: 101, role: 'OWNER', status: 'APPROVED' }],
    ['22:101', { id: 2, userId: 22, templeId: 101, role: 'ADMINISTRATOR', status: 'APPROVED' }],
  ]);

  const prismaMock = {
    $queryRaw: jest.fn().mockResolvedValue([{ '1': 1 }]),
    appUser: {
      findUnique: jest.fn(async ({ where }: any) => ({
        id: where.id,
        isDeleted: false,
        isSuspended: false,
        dharmaKarthaStatus: 'APPROVED',
        preferredLang: 'en',
        userRoles: [{ role: { code: 'DEVOTEE' } }, { role: { code: 'DHARMA_KARTHA' } }],
      })),
    },
    userSession: {
      create: jest.fn(async ({ data }: any) => ({
        ...data,
        revokedAt: null,
        user: {
          id: data.userId,
          isDeleted: false,
          isSuspended: false,
          dharmaKarthaStatus: 'APPROVED',
          preferredLang: 'en',
          userRoles: [{ role: { code: 'DEVOTEE' } }, { role: { code: 'DHARMA_KARTHA' } }],
        },
      })),
      findUnique: jest.fn(),
    },
    templeMembership: {
      findUnique: jest.fn(async ({ where }: any) => {
        const k = where?.userId_templeId;
        return k ? memberships.get(`${k.userId}:${k.templeId}`) || null : null;
      }),
      findFirst: jest.fn(async ({ where }: any) =>
        Array.from(memberships.values()).find((m) => m.id === where.id && m.templeId === where.templeId) || null,
      ),
      count: jest.fn(async () =>
        Array.from(memberships.values()).filter((m) => m.role === 'OWNER' && m.status === 'APPROVED').length,
      ),
    },
    templeVerificationDocument: {
      create: jest.fn(async ({ data }: any) => {
        const rec = { id: docs.length + 1, createdAt: new Date(), ...data };
        docs.push(rec);
        return rec;
      }),
      findMany: jest.fn(async () => docs),
    },
    temple: {
      update: jest.fn(async ({ where, data }: any) => ({ id: where.id, name: 'Temple', ...data })),
    },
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
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    tokenService = moduleRef.get(TokenService);
    prismaMock.userSession.findUnique.mockImplementation(async ({ where }: any) => {
      const s = prismaMock.userSession.create.mock.results.find((r: any) => r.value);
      return s ? await s.value : null;
    });
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('prevents ADMINISTRATOR from escalating to OWNER and protects last active OWNER', async () => {
    const adminStaff = await tokenService.issueUserSession(22, ['DEVOTEE', 'DHARMA_KARTHA']);
    const owner = await tokenService.issueUserSession(20, ['DEVOTEE', 'DHARMA_KARTHA']);

    // Need userSession lookup to match exact sid
    const sessions = new Map<string, any>();
    sessions.set(adminStaff.sessionId, {
      id: adminStaff.sessionId,
      userId: 22,
      revokedAt: null,
      user: await prismaMock.appUser.findUnique({ where: { id: 22 } }),
    });
    sessions.set(owner.sessionId, {
      id: owner.sessionId,
      userId: 20,
      revokedAt: null,
      user: await prismaMock.appUser.findUnique({ where: { id: 20 } }),
    });
    prismaMock.userSession.findUnique.mockImplementation(async ({ where }: any) => sessions.get(where.id) || null);

    // ADMINISTRATOR cannot promote to OWNER
    await request(app.getHttpServer())
      .patch('/api/v1/dharma-kartha/temples/101/staff/2')
      .set('Authorization', `Bearer ${adminStaff.accessToken}`)
      .send({ role: 'OWNER' })
      .expect(403);

    // Last active OWNER cannot be revoked
    await request(app.getHttpServer())
      .delete('/api/v1/dharma-kartha/temples/101/staff/1')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(400);
  });

  it('validates private verification document upload and rejects EXE signatures', async () => {
    const owner = await tokenService.issueUserSession(20, ['DEVOTEE', 'DHARMA_KARTHA']);
    prismaMock.userSession.findUnique.mockResolvedValue({
      id: owner.sessionId,
      userId: 20,
      revokedAt: null,
      user: await prismaMock.appUser.findUnique({ where: { id: 20 } }),
    });

    const exe = Buffer.from('MZ\x90\x00\x03\x00').toString('base64');
    await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/101/documents')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ docType: 'TRUST_DEED', base64Data: exe })
      .expect(400);

    const pdf = Buffer.from('%PDF-1.4\n%test\n').toString('base64');
    const ok = await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/101/documents')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ docType: 'TRUST_DEED', fileName: 'deed.pdf', base64Data: pdf })
      .expect(201);
    expect(ok.body.document.docType).toBe('TRUST_DEED');
  });
});
