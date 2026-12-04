import 'reflect-metadata';
jest.mock('firebase-admin/app', () => ({
  initializeApp: jest.fn(() => ({})),
  getApps: jest.fn(() => []),
}));
jest.mock('firebase-admin/auth', () => ({
  getAuth: jest.fn(() => ({ verifyIdToken: jest.fn() })),
}));
import * as crypto from 'crypto';
import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { KeyedOtpManager } from '../src/modules/auth/keyed-otp.manager';
import { TokenService, ADMIN_AUDIENCE, USER_AUDIENCE } from '../src/common/security/token.service';
import { JwtAuthGuard, RolesGuard, TempleOwnershipGuard } from '../src/common/security/guards';
import { AuthController } from '../src/modules/auth/auth.controller';
import { AdminController } from '../src/modules/admin/admin.controller';
import { DharmaKarthaController } from '../src/modules/dharma-kartha/dharma-kartha.controller';
import { TemplesController } from '../src/modules/temples/temples.controller';
import { UsersController } from '../src/modules/users/users.controller';
import { HealthController } from '../src/modules/health/health.controller';
import { CategoriesController } from '../src/modules/categories/categories.controller';
import { PanchangamController } from '../src/modules/panchangam/panchangam.controller';
import { IS_PUBLIC_KEY, ADMIN_ONLY_KEY, ROLES_KEY } from '../src/common/security/decorators';

function createMockPrisma() {
  const userSessions = new Map<string, any>();
  const adminSessions = new Map<string, any>();
  const users = new Map<number, any>([
    [
      10,
      {
        id: 10,
        phoneNumber: '9876543210',
        fullName: 'Test Devotee',
        isDeleted: false,
        isSuspended: false,
        dharmaKarthaStatus: 'NONE',
        preferredLang: 'te',
        userRoles: [{ role: { code: 'DEVOTEE' } }],
      },
    ],
    [
      20,
      {
        id: 20,
        phoneNumber: '9876543211',
        fullName: 'Test Dharma Kartha',
        isDeleted: false,
        isSuspended: false,
        dharmaKarthaStatus: 'APPROVED',
        preferredLang: 'en',
        userRoles: [{ role: { code: 'DEVOTEE' } }, { role: { code: 'DHARMA_KARTHA' } }],
      },
    ],
  ]);
  const admins = new Map<number, any>([
    [
      1,
      {
        id: 1,
        email: 'super@saranamayyappa.in',
        fullName: 'Super Admin',
        role: 'SUPER_ADMIN',
        isActive: true,
      },
    ],
  ]);

  return {
    $queryRaw: jest.fn().mockResolvedValue([{ '1': 1 }]),
    appUser: {
      findUnique: jest.fn(async ({ where }: any) => users.get(where.id) || null),
      findFirst: jest.fn(async () => null),
      update: jest.fn(async ({ where, data }: any) => {
        const u = users.get(where.id);
        if (!u) return null;
        const updated = { ...u, ...data };
        users.set(where.id, updated);
        return updated;
      }),
    },
    adminUser: {
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.id) return admins.get(where.id) || null;
        for (const a of admins.values()) {
          if (a.email === where.email) return a;
        }
        return null;
      }),
    },
    userSession: {
      create: jest.fn(async ({ data }: any) => {
        const rec = { ...data, revokedAt: null, user: users.get(data.userId) };
        userSessions.set(data.id, rec);
        return rec;
      }),
      findUnique: jest.fn(async ({ where }: any) => userSessions.get(where.id) || null),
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
      create: jest.fn(async ({ data }: any) => {
        const rec = { ...data, revokedAt: null, admin: admins.get(data.adminId) };
        adminSessions.set(data.id, rec);
        return rec;
      }),
      findUnique: jest.fn(async ({ where }: any) => adminSessions.get(where.id) || null),
      update: jest.fn(async ({ where, data }: any) => {
        const s = adminSessions.get(where.id);
        if (!s) return null;
        const updated = { ...s, ...data };
        adminSessions.set(where.id, updated);
        return updated;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const [k, s] of adminSessions.entries()) {
          if (where.sessionFamilyId && s.sessionFamilyId === where.sessionFamilyId && s.revokedAt === null) {
            adminSessions.set(k, { ...s, ...data });
            count++;
          }
        }
        return { count };
      }),
    },
    templeMembership: {
      findUnique: jest.fn(async ({ where }: any) => {
        const key = where?.userId_templeId;
        if (key?.userId === 20 && key?.templeId === 101) {
          return { id: 1, userId: 20, templeId: 101, role: 'OWNER', status: 'APPROVED' };
        }
        return null;
      }),
      findFirst: jest.fn(async ({ where }: any) => {
        if (where.userId === 20 && where.templeId === 101) {
          return { id: 1, userId: 20, templeId: 101, role: 'OWNER' };
        }
        return null;
      }),
    },
    adminAuditLog: {
      create: jest.fn(async () => ({ id: 1 })),
    },
  };
}

function makeHttpCtx(handler: any, cls: any, req: any): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => cls,
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;
}

describe('M1 Security, Authentication, RBAC & Ownership Verification', () => {
  let prisma: ReturnType<typeof createMockPrisma>;
  let tokenService: TokenService;
  let jwtAuthGuard: JwtAuthGuard;
  let rolesGuard: RolesGuard;
  let templeOwnershipGuard: TempleOwnershipGuard;
  let reflector: Reflector;

  beforeEach(() => {
    prisma = createMockPrisma();
    const jwtService = new JwtService();
    tokenService = new TokenService(jwtService, prisma as any);
    reflector = new Reflector();
    jwtAuthGuard = new JwtAuthGuard(reflector, tokenService, prisma as any);
    rolesGuard = new RolesGuard(reflector);
    templeOwnershipGuard = new TempleOwnershipGuard(reflector, prisma as any);
  });

  describe('1. OTP Bypass & Cooldown Removal', () => {
    it('rejects hardcoded 123456 OTP when real challenge is different', () => {
      const phone = '9123456789';
      KeyedOtpManager.saveChallenge(phone, '749201');
      const result = KeyedOtpManager.verify(phone, '123456');
      expect(result.valid).toBe(false);
    });

    it('enforces resend cooldown even for formerly whitelisted 6302759527', () => {
      KeyedOtpManager.saveChallenge('6302759527', '839102');
      expect(KeyedOtpManager.getRemainingCooldown('6302759527')).toBeGreaterThan(0);
      expect(KeyedOtpManager.verify('6302759527', '123456').valid).toBe(false);
      expect(KeyedOtpManager.verify('6302759527', '839102').valid).toBe(true);
    });
  });

  describe('2. JWT Issuance, Audience Separation & Refresh Rotation Replay Detection', () => {
    it('issues valid user JWT and rejects it on admin audience', async () => {
      const session = await tokenService.issueUserSession(10, ['DEVOTEE']);
      const verified = await tokenService.verifyAccessToken(session.accessToken, USER_AUDIENCE);
      expect(verified.sub).toBe(10);
      expect(verified.aud).toBe(USER_AUDIENCE);

      await expect(tokenService.verifyAccessToken(session.accessToken, ADMIN_AUDIENCE)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('issues valid admin JWT and rejects it on user audience', async () => {
      const session = await tokenService.issueAdminSession(1, 'SUPER_ADMIN');
      const verified = await tokenService.verifyAccessToken(session.accessToken, ADMIN_AUDIENCE);
      expect(verified.sub).toBe(1);
      expect(verified.aud).toBe(ADMIN_AUDIENCE);

      await expect(tokenService.verifyAccessToken(session.accessToken, USER_AUDIENCE)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rotates refresh token once and revokes entire family on replay reuse', async () => {
      const s1 = await tokenService.issueUserSession(10, ['DEVOTEE']);
      const s2 = await tokenService.rotateUserRefreshToken(s1.refreshToken, async () => ['DEVOTEE']);
      expect(s2.accessToken).toBeDefined();
      expect(s2.refreshToken).not.toBe(s1.refreshToken);

      // Replaying already-rotated s1.refreshToken must fail and revoke s2 as well
      await expect(
        tokenService.rotateUserRefreshToken(s1.refreshToken, async () => ['DEVOTEE']),
      ).rejects.toThrow(UnauthorizedException);

      // s2 is now also revoked because family was compromised
      await expect(
        tokenService.rotateUserRefreshToken(s2.refreshToken, async () => ['DEVOTEE']),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('3. Default-Deny Guards, Admin Protection, RBAC & Cross-Temple BOLA', () => {
    it('rejects unauthenticated access to UsersController, AdminController, DharmaKarthaController, and Temples mutations', async () => {
      const protectedCases: Array<[any, any]> = [
        [UsersController.prototype.getMyProfile, UsersController],
        [AdminController.prototype.getProfile, AdminController],
        [DharmaKarthaController.prototype.getDashboard, DharmaKarthaController],
        [TemplesController.prototype.createTemple, TemplesController],
      ];

      for (const [handler, cls] of protectedCases) {
        const ctx = makeHttpCtx(handler, cls, { headers: {} });
        await expect(jwtAuthGuard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
      }
    });

    it('allows @Public() devotional and health routes without token', async () => {
      const publicCases: Array<[any, any]> = [
        [HealthController.prototype.getHealth, HealthController],
        [CategoriesController.prototype.getCategoryServices, CategoriesController],
        [PanchangamController.prototype.getDayPanchangam, PanchangamController],
        [TemplesController.prototype.getTemples, TemplesController],
        [DharmaKarthaController.prototype.getPublicPublishedTemples, DharmaKarthaController],
      ];

      for (const [handler, cls] of publicCases) {
        const ctx = makeHttpCtx(handler, cls, { headers: {} });
        await expect(jwtAuthGuard.canActivate(ctx)).resolves.toBe(true);
      }
    });

    it('rejects DEVOTEE user accessing @Roles(DHARMA_KARTHA) with ForbiddenException', async () => {
      const session = await tokenService.issueUserSession(10, ['DEVOTEE']);
      const req: any = { headers: { authorization: `Bearer ${session.accessToken}` } };
      const ctx = makeHttpCtx(DharmaKarthaController.prototype.getDashboard, DharmaKarthaController, req);

      await expect(jwtAuthGuard.canActivate(ctx)).resolves.toBe(true);
      expect(() => rolesGuard.canActivate(ctx)).toThrow(ForbiddenException);
    });

    it('rejects cross-temple BOLA access via TempleOwnershipGuard', async () => {
      const session = await tokenService.issueUserSession(20, ['DEVOTEE', 'DHARMA_KARTHA']);
      const reqOwned: any = {
        headers: { authorization: `Bearer ${session.accessToken}` },
        params: { id: '101' },
      };
      const ctxOwned = makeHttpCtx(
        DharmaKarthaController.prototype.updateTemple,
        DharmaKarthaController,
        reqOwned,
      );
      await expect(jwtAuthGuard.canActivate(ctxOwned)).resolves.toBe(true);
      await expect(templeOwnershipGuard.canActivate(ctxOwned)).resolves.toBe(true);

      const reqOther: any = {
        headers: { authorization: `Bearer ${session.accessToken}` },
        params: { id: '999' },
      };
      const ctxOther = makeHttpCtx(
        DharmaKarthaController.prototype.updateTemple,
        DharmaKarthaController,
        reqOther,
      );
      await expect(jwtAuthGuard.canActivate(ctxOther)).resolves.toBe(true);
      await expect(templeOwnershipGuard.canActivate(ctxOther)).rejects.toThrow(ForbiddenException);
    });

    it('marks AdminController with @AdminOnly() and CategoriesController mutations with @AdminOnly()', () => {
      expect(reflector.get<boolean>(ADMIN_ONLY_KEY, AdminController)).toBe(true);
      expect(reflector.get<boolean>(IS_PUBLIC_KEY, AdminController.prototype.login)).toBe(true);
      expect(
        reflector.get<boolean>(ADMIN_ONLY_KEY, CategoriesController.prototype.storeSubcategoryImage),
      ).toBe(true);
      expect(reflector.get<string[]>(ROLES_KEY, DharmaKarthaController.prototype.getDashboard)).toEqual([
        'DHARMA_KARTHA',
      ]);
    });
  });

  describe('4. Social Token Rejection & Account Deletion Session Revocation', () => {
    it('rejects synthetic Google tokens and wrong-audience Apple tokens', async () => {
      const authController = new AuthController(
        prisma as any,
        {} as any,
        {} as any,
        tokenService,
      );

      await expect(
        authController.googleAuth({ idToken: 'dynamic_google__payload_fake' }),
      ).rejects.toThrow(UnauthorizedException);

      // Craft a JWT with wrong Apple audience (com.saranam.ayyappa instead of in.saranamayyappa.app)
      const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'test-kid' })).toString('base64url');
      const payload = Buffer.from(
        JSON.stringify({
          iss: 'https://appleid.apple.com',
          aud: 'com.saranam.ayyappa',
          sub: 'apple-sub-1',
          exp: Math.floor(Date.now() / 1000) + 3600,
        }),
      ).toString('base64url');
      const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
      const signer = crypto.createSign('RSA-SHA256');
      signer.update(`${header}.${payload}`);
      const sig = signer.sign(privateKey).toString('base64url');
      jest.spyOn(authController as any, 'getAppleSigningKey').mockResolvedValue(publicKey);

      await expect(
        authController.appleAuth({ identityToken: `${header}.${payload}.${sig}` }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('revokes all active sessions when authenticated user deletes account', async () => {
      const session = await tokenService.issueUserSession(10, ['DEVOTEE']);
      KeyedOtpManager.saveChallenge('9876543210', '654321');
      const authController = new AuthController(
        prisma as any,
        {} as any,
        {} as any,
        tokenService,
      );

      const res = await authController.deleteAccount(
        {
          id: 10,
          principalType: 'USER',
          sid: session.sessionId,
          roles: ['DEVOTEE'],
          dharmaKarthaStatus: 'NONE',
          preferredLang: 'te',
        },
        { otp: '654321', reason: 'Test deletion' },
      );

      expect(res.success).toBe(true);
      await expect(
        tokenService.rotateUserRefreshToken(session.refreshToken, async () => ['DEVOTEE']),
      ).rejects.toThrow(UnauthorizedException);
    });
  });
});
