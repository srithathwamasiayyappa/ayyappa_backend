import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { PrismaModule } from '../src/database/prisma.module';
import { PrismaService } from '../src/database/prisma.service';
import { SecurityModule } from '../src/common/security/security.module';
import { TokenService } from '../src/common/security/token.service';
import { UsersController } from '../src/modules/users/users.controller';
import { UsersService } from '../src/modules/users/users.service';

describe('M3 Favorite Temples API & Ownership Verification', () => {
  let app: INestApplication;
  let tokenService: TokenService;
  const favorites = new Map<string, any>();
  const sessions = new Map<string, any>();

  const prismaMock = {
    appUser: {
      findUnique: jest.fn(async ({ where }: any) => ({
        id: where.id,
        isDeleted: false,
        isSuspended: false,
        dharmaKarthaStatus: 'NONE',
        preferredLang: 'en',
        userRoles: [{ role: { code: 'DEVOTEE' } }],
      })),
    },
    userSession: {
      create: jest.fn(async ({ data }: any) => {
        const rec = {
          ...data,
          revokedAt: null,
          user: {
            id: data.userId,
            isDeleted: false,
            isSuspended: false,
            dharmaKarthaStatus: 'NONE',
            preferredLang: 'en',
            userRoles: [{ role: { code: 'DEVOTEE' } }],
          },
        };
        sessions.set(data.id, rec);
        return rec;
      }),
      findUnique: jest.fn(async ({ where }: any) => sessions.get(where.id) || null),
    },
    temple: {
      findUnique: jest.fn(async ({ where }: any) =>
        where.id === 101 ? { id: 101, slug: 'sri-ayyappa', name: 'Sri Ayyappa', status: 'PUBLISHED' } : null,
      ),
    },
    templeFavorite: {
      upsert: jest.fn(async ({ where, create }: any) => {
        const key = `${where.userId_templeId.userId}:${where.userId_templeId.templeId}`;
        if (!favorites.has(key)) {
          favorites.set(key, { id: favorites.size + 1, ...create, createdAt: new Date() });
        }
        return favorites.get(key);
      }),
      findMany: jest.fn(async ({ where }: any) =>
        Array.from(favorites.values())
          .filter((f) => f.userId === where.userId)
          .map((f) => ({ ...f, temple: { id: 101, name: 'Sri Ayyappa', status: 'PUBLISHED' } })),
      ),
      deleteMany: jest.fn(async ({ where }: any) => {
        favorites.delete(`${where.userId}:${where.templeId}`);
        return { count: 1 };
      }),
    },
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PrismaModule, SecurityModule],
      controllers: [UsersController],
      providers: [UsersService],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
    tokenService = moduleRef.get(TokenService);
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('rejects unauthenticated favorite requests and prevents duplicates & cross-user leakage', async () => {
    await request(app.getHttpServer()).get('/api/v1/users/me/favorite-temples').expect(401);

    const userA = await tokenService.issueUserSession(10, ['DEVOTEE']);
    const userB = await tokenService.issueUserSession(11, ['DEVOTEE']);

    await request(app.getHttpServer())
      .post('/api/v1/users/me/favorite-temples/101')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(201);

    // Idempotent duplicate favorite
    await request(app.getHttpServer())
      .post('/api/v1/users/me/favorite-temples/101')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(201);

    const listA = await request(app.getHttpServer())
      .get('/api/v1/users/me/favorite-temples')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);
    expect(listA.body.favorites.length).toBe(1);

    const listB = await request(app.getHttpServer())
      .get('/api/v1/users/me/favorite-temples')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .expect(200);
    expect(listB.body.favorites.length).toBe(0);

    await request(app.getHttpServer())
      .delete('/api/v1/users/me/favorite-temples/101')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);
  });
});
