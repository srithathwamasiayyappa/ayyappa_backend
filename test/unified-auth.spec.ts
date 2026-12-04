import 'reflect-metadata';
jest.mock('firebase-admin/app', () => ({
  initializeApp: jest.fn(() => ({})),
  getApps: jest.fn(() => []),
}));
jest.mock('firebase-admin/auth', () => ({
  getAuth: jest.fn(() => ({ verifyIdToken: jest.fn() })),
}));

import { BadRequestException, ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { normalizeMobileNumber, getPhoneLookupVariants } from '../src/common/utils/phone.util';
import { validatePasswordPolicy, hashPassword, verifyPassword } from '../src/common/security/password.util';
import { AuthController } from '../src/modules/auth/auth.controller';
import { AuthSessionService } from '../src/modules/auth/auth-session.service';
import { TokenService } from '../src/common/security/token.service';
import { UsersService } from '../src/modules/users/users.service';
import { KeyedOtpManager } from '../src/modules/auth/keyed-otp.manager';

function createUnifiedAuthMockPrisma() {
  const users = new Map<number, any>();
  const userSessions = new Map<string, any>();

  return {
    users,
    $queryRaw: jest.fn(async () => [{ 1: 1 }]),
    appUser: {
      findFirst: jest.fn(async ({ where }: any) => {
        for (const u of users.values()) {
          if (where?.isDeleted === false && u.isDeleted) continue;
          if (where?.id?.not !== undefined && u.id === where.id.not) continue;
          if (where?.phoneNumber?.in && where.phoneNumber.in.includes(u.phoneNumber)) {
            return u;
          }
          if (where?.googleId && u.googleId === where.googleId) {
            return u;
          }
          if (where?.appleId && u.appleId === where.appleId) {
            return u;
          }
          if (where?.email && u.email && u.email.toLowerCase() === String(where.email).toLowerCase()) {
            return u;
          }
        }
        return null;
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        if (where?.id !== undefined) return users.get(where.id) || null;
        if (where?.email) {
          for (const u of users.values()) {
            if (u.email && u.email.toLowerCase() === String(where.email).toLowerCase()) return u;
          }
        }
        return null;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const existing = users.get(where.id);
        if (!existing) return null;
        const updated = { ...existing, ...data };
        users.set(where.id, updated);
        return updated;
      }),
    },
    userSession: {
      create: jest.fn(async ({ data }: any) => {
        const rec = { ...data, createdAt: new Date(), lastUsedAt: new Date(), revokedAt: null };
        userSessions.set(data.id, rec);
        return rec;
      }),
      findUnique: jest.fn(async ({ where }: any) => userSessions.get(where.id) || null),
      findFirst: jest.fn(async ({ where, orderBy }: any) => {
        const list: any[] = [];
        for (const s of userSessions.values()) {
          if (where?.sessionFamilyId && s.sessionFamilyId !== where.sessionFamilyId) continue;
          if (where?.userId !== undefined && s.userId !== where.userId) continue;
          list.push(s);
        }
        if (orderBy?.createdAt === 'asc') {
          list.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
        }
        return list[0] || null;
      }),
      findMany: jest.fn(async ({ where }: any) => {
        const list: any[] = [];
        for (const s of userSessions.values()) {
          if (where?.userId !== undefined && s.userId !== where.userId) continue;
          if (where?.revokedAt === null && s.revokedAt !== null) continue;
          list.push(s);
        }
        return list;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const [k, s] of userSessions.entries()) {
          if (where?.userId !== undefined && s.userId !== where.userId) continue;
          if (where?.id?.not !== undefined && s.id === where.id.not) continue;
          if (where?.id && typeof where.id === 'string' && s.id !== where.id) continue;
          if (where?.revokedAt === null && s.revokedAt !== null) continue;
          userSessions.set(k, { ...s, ...data });
          count++;
        }
        return { count };
      }),
    },
    socialAuthAccount: {
      findUnique: jest.fn(async () => null),
      upsert: jest.fn(async () => ({ id: 1 })),
      deleteMany: jest.fn(async ({ where }: any) => {
        if (where?.userId && users.has(where.userId)) {
          const u = users.get(where.userId);
          u.socialAccounts = (u.socialAccounts || []).filter(
            (s: any) => String(s.provider || '').toUpperCase() !== String(where.provider || '').toUpperCase(),
          );
        }
        return { count: 1 };
      }),
    },
    userSessions,
    templeMembership: {
      findMany: jest.fn(async () => []),
    },
  };
}

describe('Unified Authentication, Mobile Normalization, Passwords & Account Linking', () => {
  describe('1. Mobile Number Normalization', () => {
    it('normalizes Indian 10-digit, +91, 0-prefixed, and 91-prefixed formats to +91XXXXXXXXXX', () => {
      const variants = ['9876543210', '+91 98765-43210', '09876543210', '919876543210'];
      for (const v of variants) {
        const res = normalizeMobileNumber(v);
        expect(res.canonicalE164).toBe('+919876543210');
        expect(res.national10).toBe('9876543210');
        expect(res.variants).toContain('+919876543210');
        expect(res.variants).toContain('9876543210');
      }
    });

    it('accepts valid international E.164 numbers and builds lookup variants', () => {
      const res = normalizeMobileNumber('+14155552671');
      expect(res.canonicalE164).toBe('+14155552671');
      expect(getPhoneLookupVariants('+91 9876543210')).toContain('9876543210');
    });

    it('rejects malformed or invalid Indian mobile numbers', () => {
      expect(() => normalizeMobileNumber('12345')).toThrow(BadRequestException);
      expect(() => normalizeMobileNumber('1234567890')).toThrow(BadRequestException);
    });
  });

  describe('2. Passphrase Policy & Hashing (No 72-Byte Truncation)', () => {
    it('enforces minimum 15 characters and rejects mismatched or common passwords', () => {
      expect(() => validatePasswordPolicy('short123')).toThrow(BadRequestException);
      expect(() => validatePasswordPolicy('swamiye saranam ayyappa', 'different passphrase')).toThrow(
        BadRequestException,
      );
      expect(() => validatePasswordPolicy('password1234567')).toThrow(BadRequestException);
      expect(() => validatePasswordPolicy('Swamiye Saranam Ayyappa 2026!')).not.toThrow();
    });

    it('hashes with scrypt-v1 and distinguishes characters beyond byte 72', async () => {
      const base72 = 'A'.repeat(72);
      const passA = `${base72}-Saranam-One`;
      const passB = `${base72}-Saranam-Two`;

      const { hash, algo } = await hashPassword(passA);
      expect(algo).toBe('scrypt');
      expect(await verifyPassword(passA, hash)).toBe(true);
      expect(await verifyPassword(passB, hash)).toBe(false);
    });

    it('verifies legacy bcrypt hashes seamlessly', async () => {
      const legacyHash = await bcrypt.hash('LegacyDevoteePassphrase123!', 10);
      expect(await verifyPassword('LegacyDevoteePassphrase123!', legacyHash)).toBe(true);
      expect(await verifyPassword('WrongPassphrase1234567890!', legacyHash)).toBe(false);
    });
  });

  describe('3. Non-Enumerating Mobile Continuation & Password Login', () => {
    let prisma: ReturnType<typeof createUnifiedAuthMockPrisma>;
    let authController: AuthController;

    beforeEach(async () => {
      prisma = createUnifiedAuthMockPrisma();
      const jwtService = new JwtService();
      const tokenService = new TokenService(jwtService, prisma as any);
      const authSessionService = new AuthSessionService(prisma as any, tokenService);
      authController = new AuthController(prisma as any, {} as any, authSessionService, tokenService);

      const { hash, algo } = await hashPassword('Swamiye Saranam Ayyappa 2026!');
      prisma.users.set(101, {
        id: 101,
        phoneNumber: '+919876543210',
        mobileVerified: true,
        email: 'devotee@saranam.in',
        emailVerified: true,
        fullName: 'Saranam Devotee',
        passwordHash: hash,
        passwordAlgo: algo,
        isDeleted: false,
        isSuspended: false,
        dharmaKarthaStatus: 'NONE',
        preferredLang: 'en',
        userRoles: [{ role: { code: 'DEVOTEE' } }],
      });
      prisma.users.set(102, {
        id: 102,
        phoneNumber: '+919876543211',
        mobileVerified: true,
        email: null,
        emailVerified: false,
        fullName: 'Google Only User',
        passwordHash: null,
        passwordAlgo: null,
        isDeleted: false,
        isSuspended: false,
        dharmaKarthaStatus: 'NONE',
        preferredLang: 'en',
        userRoles: [{ role: { code: 'DEVOTEE' } }],
      });
    });

    it('returns identical non-enumerating responses for registered, passwordless, and unknown numbers', async () => {
      const r1 = await authController.mobileContinue({ phoneNumber: '9876543210' });
      const r2 = await authController.mobileContinue({ phoneNumber: '+919876543211' });
      const r3 = await authController.mobileContinue({ phoneNumber: '9999988888' });

      for (const r of [r1, r2, r3]) {
        expect(r.success).toBe(true);
        expect(r.nextStep).toBe('AUTH_METHODS');
        expect(r.methods).toEqual(['PASSWORD', 'OTP']);
        expect(r.normalizedPhone).toMatch(/^\+91\d{10}$/);
        expect((r as any).userId).toBeUndefined();
        expect((r as any).hasPassword).toBeUndefined();
        expect((r as any).fullName).toBeUndefined();
        expect((r as any).email).toBeUndefined();
        expect((r as any).roles).toBeUndefined();
      }
    });

    it('authenticates existing user via normalized mobile number and password', async () => {
      const res = await authController.loginWithPassword({
        identifier: '9876543210',
        password: 'Swamiye Saranam Ayyappa 2026!',
      });
      expect(res.success).toBe(true);
      expect(res.accessToken).toBeDefined();
      expect(res.refreshToken).toBeDefined();
      expect(res.user.id).toBe(101);
    });

    it('rejects wrong password or passwordless account with UnauthorizedException', async () => {
      await expect(
        authController.loginWithPassword({
          identifier: '+919876543210',
          password: 'Wrong Passphrase 2026!',
        }),
      ).rejects.toThrow(UnauthorizedException);

      await expect(
        authController.loginWithPassword({
          identifier: '9876543211',
          password: 'Swamiye Saranam Ayyappa 2026!',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('4. Identity Linking Conflict Protection', () => {
    it('prevents linking a mobile number or email already owned by another account', async () => {
      const prisma = createUnifiedAuthMockPrisma();
      prisma.users.set(201, {
        id: 201,
        phoneNumber: '+919111122222',
        email: 'first@saranam.in',
        isDeleted: false,
      });
      prisma.users.set(202, {
        id: 202,
        phoneNumber: '',
        email: null,
        isDeleted: false,
      });

      const usersService = new UsersService(prisma as any);

      const mobileOtpKey = 'link:mobile:202:+919111122222';
      KeyedOtpManager.saveChallenge(mobileOtpKey, '654321');
      await expect(usersService.verifyAndLinkMobile(202, '9111122222', '654321')).rejects.toThrow(
        ConflictException,
      );

      const emailOtpKey = 'email_link:202:first@saranam.in';
      KeyedOtpManager.saveChallenge(emailOtpKey, '123456');
      await expect(usersService.verifyAndLinkEmail(202, 'first@saranam.in', '123456')).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('5. Email+Password, Legacy Bcrypt Upgrade & Recovery Security', () => {
    it('supports verified email+password login and rejects unverified email login', async () => {
      const prisma = createUnifiedAuthMockPrisma();
      const jwtService = new JwtService();
      const tokenService = new TokenService(jwtService, prisma as any);
      const authSessionService = new AuthSessionService(prisma as any, tokenService);
      const authController = new AuthController(prisma as any, {} as any, authSessionService, tokenService);

      const { hash, algo } = await hashPassword('Swamiye Saranam Ayyappa 2026!');
      prisma.users.set(301, {
        id: 301,
        phoneNumber: '+919876500301',
        mobileVerified: true,
        email: 'verified@saranam.in',
        emailVerified: true,
        passwordHash: hash,
        passwordAlgo: algo,
        isDeleted: false,
        isSuspended: false,
        preferredLang: 'en',
        userRoles: [{ role: { code: 'DEVOTEE' } }],
      });
      prisma.users.set(302, {
        id: 302,
        phoneNumber: '+919876500302',
        mobileVerified: true,
        email: 'unverified@saranam.in',
        emailVerified: false,
        passwordHash: hash,
        passwordAlgo: algo,
        isDeleted: false,
        isSuspended: false,
        preferredLang: 'en',
        userRoles: [{ role: { code: 'DEVOTEE' } }],
      });

      const ok = await authController.loginWithEmailPassword({
        email: 'verified@saranam.in',
        password: 'Swamiye Saranam Ayyappa 2026!',
      });
      expect(ok.success).toBe(true);
      expect(ok.user.id).toBe(301);

      await expect(
        authController.loginWithEmailPassword({
          email: 'unverified@saranam.in',
          password: 'Swamiye Saranam Ayyappa 2026!',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('preserves legacy bcrypt login compatibility without silently migrating potentially truncated passwords', async () => {
      const prisma = createUnifiedAuthMockPrisma();
      const jwtService = new JwtService();
      const tokenService = new TokenService(jwtService, prisma as any);
      const authSessionService = new AuthSessionService(prisma as any, tokenService);
      const authController = new AuthController(prisma as any, {} as any, authSessionService, tokenService);

      const legacyHash = await bcrypt.hash('LegacyShortPassphrase123!', 10);
      prisma.users.set(303, {
        id: 303,
        phoneNumber: '+919876500303',
        mobileVerified: true,
        passwordHash: legacyHash,
        passwordAlgo: 'bcrypt',
        isDeleted: false,
        isSuspended: false,
        preferredLang: 'en',
        userRoles: [{ role: { code: 'DEVOTEE' } }],
      });

      const res = await authController.loginWithPassword({
        identifier: '9876500303',
        password: 'LegacyShortPassphrase123!',
      });
      expect(res.success).toBe(true);
      const unchanged = prisma.users.get(303);
      expect(unchanged.passwordAlgo).toBe('bcrypt');
      expect(unchanged.passwordHash).toBe(legacyHash);
    });

    it('enforces purpose-bound recovery OTP and revokes active sessions on password reset', async () => {
      const prisma = createUnifiedAuthMockPrisma();
      const jwtService = new JwtService();
      const tokenService = new TokenService(jwtService, prisma as any);
      const authSessionService = new AuthSessionService(prisma as any, tokenService);
      const authController = new AuthController(prisma as any, {} as any, authSessionService, tokenService);

      const { hash, algo } = await hashPassword('OldPassphrase 2026!!');
      prisma.users.set(304, {
        id: 304,
        phoneNumber: '+919876500304',
        mobileVerified: true,
        email: 'recover@saranam.in',
        emailVerified: true,
        passwordHash: hash,
        passwordAlgo: algo,
        isDeleted: false,
        isSuspended: false,
        preferredLang: 'en',
        userRoles: [{ role: { code: 'DEVOTEE' } }],
      });
      prisma.userSessions.set('sess-304', {
        id: 'sess-304',
        userId: 304,
        revokedAt: null,
        createdAt: new Date(),
        lastUsedAt: new Date(),
      });

      const initUnknown = await authController.forgotPassword({ identifier: '+919999900000' });
      expect(initUnknown.success).toBe(true);

      // Wrong-purpose OTP (e.g., mobile_link instead of recovery:mobile) must fail
      KeyedOtpManager.saveChallenge('mobile_link:304:+919876500304', '111222');
      await expect(
        authController.resetPassword({
          identifier: '9876500304',
          otp: '111222',
          newPassword: 'NewStrongPassphrase 2026!',
          confirmPassword: 'NewStrongPassphrase 2026!',
        }),
      ).rejects.toThrow(BadRequestException);

      // Recovery-purpose OTP succeeds and revokes active sessions
      KeyedOtpManager.saveChallenge('recovery:mobile:+919876500304', '654987');
      const resetRes = await authController.resetPassword({
        identifier: '9876500304',
        otp: '654987',
        newPassword: 'NewStrongPassphrase 2026!',
        confirmPassword: 'NewStrongPassphrase 2026!',
      });
      expect(resetRes.success).toBe(true);
      expect(prisma.userSessions.get('sess-304')?.revokedAt).not.toBeNull();
      expect(await verifyPassword('NewStrongPassphrase 2026!', prisma.users.get(304).passwordHash)).toBe(true);
    });
  });

  describe('6. Provider Unlinking & Session Management', () => {
    it('prevents unlinking the last usable login method and allows when backup exists', async () => {
      const prisma = createUnifiedAuthMockPrisma();
      const usersService = new UsersService(prisma as any);

      prisma.users.set(401, {
        id: 401,
        phoneNumber: '',
        mobileVerified: false,
        email: 'googleonly@saranam.in',
        emailVerified: true,
        passwordHash: null,
        googleId: 'g-401',
        appleId: null,
        socialAccounts: [{ provider: 'GOOGLE' }],
        isDeleted: false,
      });

      await expect(usersService.unlinkProvider(401, 'google')).rejects.toThrow(BadRequestException);

      prisma.users.set(402, {
        id: 402,
        phoneNumber: '+919876500402',
        mobileVerified: true,
        email: 'dual@saranam.in',
        emailVerified: true,
        passwordHash: null,
        googleId: 'g-402',
        appleId: null,
        socialAccounts: [{ provider: 'GOOGLE' }],
        isDeleted: false,
      });

      const res = await usersService.unlinkProvider(402, 'google');
      expect(res.success).toBe(true);
      expect(res.linkedAccounts.google.connected).toBe(false);
    });
  });

  describe('7. Phase 3 Security: Recovery Replay, Recent Auth Across Refresh, Social Linking & Role Escalation', () => {
    it('prevents reuse (replay) of a consumed password recovery OTP', async () => {
      const prisma = createUnifiedAuthMockPrisma();
      const jwtService = new JwtService();
      const tokenService = new TokenService(jwtService, prisma as any);
      const authSessionService = new AuthSessionService(prisma as any, tokenService);
      const authController = new AuthController(prisma as any, {} as any, authSessionService, tokenService);

      const { hash, algo } = await hashPassword('InitialPassphrase 2026!');
      prisma.users.set(501, {
        id: 501,
        phoneNumber: '+919876500501',
        mobileVerified: true,
        passwordHash: hash,
        passwordAlgo: algo,
        isDeleted: false,
        isSuspended: false,
        userRoles: [{ role: { code: 'DEVOTEE' } }],
      });

      KeyedOtpManager.saveChallenge('recovery:mobile:+919876500501', '777888');
      const ok = await authController.resetPassword({
        identifier: '9876500501',
        otp: '777888',
        newPassword: 'UpdatedPassphrase 2026!',
        confirmPassword: 'UpdatedPassphrase 2026!',
      });
      expect(ok.success).toBe(true);

      await expect(
        authController.resetPassword({
          identifier: '9876500501',
          otp: '777888',
          newPassword: 'ReplayPassphrase 2026!',
          confirmPassword: 'ReplayPassphrase 2026!',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('enforces recent authentication from root session family even after refresh-token rotation', async () => {
      const prisma = createUnifiedAuthMockPrisma();
      const jwtService = new JwtService();
      const tokenService = new TokenService(jwtService, prisma as any);
      const authSessionService = new AuthSessionService(prisma as any, tokenService);

      const fortyMinsAgo = new Date(Date.now() - 40 * 60 * 1000);
      prisma.userSessions.set('root-sess-502', {
        id: 'root-sess-502',
        userId: 502,
        sessionFamilyId: 'fam-502',
        createdAt: fortyMinsAgo,
        revokedAt: new Date(),
      });
      prisma.userSessions.set('rotated-sess-502', {
        id: 'rotated-sess-502',
        userId: 502,
        sessionFamilyId: 'fam-502',
        createdAt: new Date(), // refreshed just now!
        revokedAt: null,
      });

      await expect(
        authSessionService.assertRecentAuthentication(502, 'rotated-sess-502'),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('rejects mock tokens on linkGoogleAccount and rejects duplicate Google identity owned by another user', async () => {
      const prisma = createUnifiedAuthMockPrisma();
      const jwtService = new JwtService();
      const tokenService = new TokenService(jwtService, prisma as any);
      const authSessionService = new AuthSessionService(prisma as any, tokenService);
      const authController = new AuthController(prisma as any, {} as any, authSessionService, tokenService);

      prisma.users.set(601, { id: 601, googleId: 'g-sub-taken', isDeleted: false });
      prisma.users.set(602, { id: 602, googleId: null, isDeleted: false, userRoles: [{ role: { code: 'DEVOTEE' } }] });

      await expect(
        authController.linkGoogleAccount({ id: 602 } as any, { idToken: 'dev_mock_token' }),
      ).rejects.toThrow(UnauthorizedException);

      process.env.GOOGLE_WEB_CLIENT_ID = 'test-client-id';
      const origFetch = global.fetch;
      global.fetch = jest.fn(async () => ({
        ok: true,
        json: async () => ({
          iss: 'https://accounts.google.com',
          aud: 'test-client-id',
          sub: 'g-sub-taken',
          email: 'taken@saranam.in',
          email_verified: true,
        }),
      })) as any;

      try {
        await expect(
          authController.linkGoogleAccount({ id: 602 } as any, { idToken: 'real.google.jwt' }),
        ).rejects.toThrow(ConflictException);
      } finally {
        global.fetch = origFetch;
      }
    });

    it('prevents role escalation in completeAccount (DHARMA_KARTHA only sets PENDING_ONBOARDING)', async () => {
      const prisma = createUnifiedAuthMockPrisma();
      const jwtService = new JwtService();
      const tokenService = new TokenService(jwtService, prisma as any);
      const authSessionService = new AuthSessionService(prisma as any, tokenService);
      const authController = new AuthController(prisma as any, {} as any, authSessionService, tokenService);

      prisma.users.set(701, {
        id: 701,
        phoneNumber: '+919876500701',
        mobileVerified: true,
        dharmaKarthaStatus: 'NONE',
        isDeleted: false,
        userRoles: [{ role: { code: 'DEVOTEE' } }],
      });

      const res = await authController.completeAccount({ id: 701 } as any, {
        fullName: 'Applicant Devotee',
        desiredRole: 'DHARMA_KARTHA',
      });
      expect(res.success).toBe(true);
      expect(prisma.users.get(701).dharmaKarthaStatus).toBe('PENDING_ONBOARDING');
    });
  });
});
