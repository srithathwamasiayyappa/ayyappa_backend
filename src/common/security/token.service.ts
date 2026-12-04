import { Injectable, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as crypto from 'crypto';
import { PrismaService } from '../../database/prisma.service';
import { ACCOUNT_BLOCKED_MESSAGE } from './constants';

export const JWT_ISSUER = 'saranam-ayyappa-api';
export const USER_AUDIENCE = 'saranam-ayyappa-app';
export const ADMIN_AUDIENCE = 'saranam-ayyappa-admin';
export const ACCESS_TOKEN_TTL_SEC = 7 * 24 * 60 * 60; // 7 days (10,080 minutes)
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days (43,200 minutes)

export interface AccessTokenClaims {
  sub: number;
  principalType: 'USER' | 'ADMIN';
  sid: string;
  roles: string[];
  iss?: string;
  aud?: string;
}

@Injectable()
export class TokenService implements OnModuleInit {
  private readonly accessSecret: string;
  private readonly refreshSecret: string;

  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {
    const isProd = process.env.NODE_ENV === 'production';
    const envAccess = process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET;
    const envRefresh = process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET;

    if (isProd && (!envAccess || !envRefresh || envAccess.length < 32)) {
      throw new Error(
        'FATAL: JWT_ACCESS_SECRET and JWT_REFRESH_SECRET (>= 32 chars) must be configured in production.',
      );
    }

    // In non-production/test environments without env vars, use ephemeral CSPRNG secrets (never hardcoded strings)
    this.accessSecret = envAccess || crypto.randomBytes(48).toString('hex');
    this.refreshSecret = envRefresh || crypto.randomBytes(48).toString('hex');
  }

  onModuleInit() {
    // Constructor already validates production secrets on startup
  }

  hashToken(rawToken: string): string {
    return crypto.createHmac('sha256', this.refreshSecret).update(rawToken).digest('hex');
  }

  async issueUserSession(
    userId: number,
    roles: string[],
    meta?: { deviceName?: string; platform?: string; familyId?: string },
  ) {
    const sid = crypto.randomUUID();
    const sessionFamilyId = meta?.familyId || crypto.randomUUID();
    const rawRefreshToken = `${sid}.${crypto.randomBytes(48).toString('base64url')}`;
    const refreshTokenHash = this.hashToken(rawRefreshToken);
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

    await this.prisma.userSession.create({
      data: {
        id: sid,
        userId,
        refreshTokenHash,
        sessionFamilyId,
        deviceName: meta?.deviceName?.slice(0, 120) || null,
        platform: meta?.platform?.slice(0, 30) || null,
        expiresAt,
      },
    });

    const accessToken = await this.jwtService.signAsync(
      {
        sub: userId,
        principalType: 'USER',
        sid,
        roles,
      } satisfies AccessTokenClaims,
      {
        secret: this.accessSecret,
        expiresIn: ACCESS_TOKEN_TTL_SEC,
        issuer: JWT_ISSUER,
        audience: USER_AUDIENCE,
      },
    );

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      expiresIn: ACCESS_TOKEN_TTL_SEC,
      sessionId: sid,
    };
  }

  async rotateUserRefreshToken(rawRefreshToken: string, rolesResolver: (userId: number) => Promise<string[]>) {
    if (!rawRefreshToken || !rawRefreshToken.includes('.')) {
      throw new UnauthorizedException('Invalid refresh token format.');
    }
    const [sid] = rawRefreshToken.split('.');
    const session = await this.prisma.userSession.findUnique({
      where: { id: sid },
      include: { user: true },
    });

    if (session?.user?.isSuspended) {
      throw new UnauthorizedException(ACCOUNT_BLOCKED_MESSAGE);
    }
    if (!session || !session.user || session.user.isDeleted) {
      throw new UnauthorizedException('Session is invalid or account is inactive.');
    }

    // Replay detection: if session was already revoked, revoke entire family
    if (session.revokedAt) {
      await this.prisma.userSession.updateMany({
        where: { sessionFamilyId: session.sessionFamilyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Refresh token reuse detected. All sessions in family revoked.');
    }

    if (session.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException('Refresh token expired.');
    }

    const presentedHash = this.hashToken(rawRefreshToken);
    const a = Buffer.from(presentedHash, 'hex');
    const b = Buffer.from(session.refreshTokenHash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      await this.prisma.userSession.updateMany({
        where: { sessionFamilyId: session.sessionFamilyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Refresh token mismatch. Session family revoked.');
    }

    // Revoke current session and issue rotated successor in same family
    await this.prisma.userSession.update({
      where: { id: session.id },
      data: { revokedAt: new Date(), lastUsedAt: new Date() },
    });

    const roles = await rolesResolver(session.userId);
    return this.issueUserSession(session.userId, roles, {
      deviceName: session.deviceName || undefined,
      platform: session.platform || undefined,
      familyId: session.sessionFamilyId,
    });
  }

  async revokeUserSession(sessionId: string) {
    await this.prisma.userSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeAllUserSessions(userId: number) {
    await this.prisma.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async issueAdminSession(adminId: number, role: string, familyId?: string) {
    const sid = crypto.randomUUID();
    const sessionFamilyId = familyId || crypto.randomUUID();
    const rawRefreshToken = `${sid}.${crypto.randomBytes(48).toString('base64url')}`;
    const refreshTokenHash = this.hashToken(rawRefreshToken);
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

    await this.prisma.adminSession.create({
      data: {
        id: sid,
        adminId,
        refreshTokenHash,
        sessionFamilyId,
        expiresAt,
      },
    });

    const accessToken = await this.jwtService.signAsync(
      {
        sub: adminId,
        principalType: 'ADMIN',
        sid,
        roles: [role],
      } satisfies AccessTokenClaims,
      {
        secret: this.accessSecret,
        expiresIn: ACCESS_TOKEN_TTL_SEC,
        issuer: JWT_ISSUER,
        audience: ADMIN_AUDIENCE,
      },
    );

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      expiresIn: ACCESS_TOKEN_TTL_SEC,
      sessionId: sid,
    };
  }

  async rotateAdminRefreshToken(rawRefreshToken: string) {
    if (!rawRefreshToken || !rawRefreshToken.includes('.')) {
      throw new UnauthorizedException('Invalid admin refresh token.');
    }
    const [sid] = rawRefreshToken.split('.');
    const session = await this.prisma.adminSession.findUnique({
      where: { id: sid },
      include: { admin: true },
    });

    if (!session || !session.admin || !session.admin.isActive) {
      throw new UnauthorizedException('Admin session invalid or inactive.');
    }

    if (session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
      await this.prisma.adminSession.updateMany({
        where: { sessionFamilyId: session.sessionFamilyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Admin refresh token expired or revoked.');
    }

    const presentedHash = this.hashToken(rawRefreshToken);
    const a = Buffer.from(presentedHash, 'hex');
    const b = Buffer.from(session.refreshTokenHash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      await this.prisma.adminSession.updateMany({
        where: { sessionFamilyId: session.sessionFamilyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Admin refresh token mismatch.');
    }

    await this.prisma.adminSession.update({
      where: { id: session.id },
      data: { revokedAt: new Date(), lastUsedAt: new Date() },
    });

    return this.issueAdminSession(session.adminId, session.admin.role, session.sessionFamilyId);
  }

  async revokeAdminSession(sessionId: string) {
    await this.prisma.adminSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async verifyAccessToken(token: string, expectedAudience: string): Promise<AccessTokenClaims> {
    try {
      return await this.jwtService.verifyAsync<AccessTokenClaims>(token, {
        secret: this.accessSecret,
        issuer: JWT_ISSUER,
        audience: expectedAudience,
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired access token.');
    }
  }
}
