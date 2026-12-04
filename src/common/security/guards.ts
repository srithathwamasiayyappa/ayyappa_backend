import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../database/prisma.service';
import {
  ADMIN_ONLY_KEY,
  IS_PUBLIC_KEY,
  ROLES_KEY,
  TEMPLE_ACCESS_KEY,
} from './decorators';
import { ADMIN_AUDIENCE, TokenService, USER_AUDIENCE } from './token.service';
import { ACCOUNT_BLOCKED_MESSAGE } from './constants';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokenService: TokenService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const isAdminOnly = this.reflector.getAllAndOverride<boolean>(ADMIN_ONLY_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const req = context.switchToHttp().getRequest();
    const authHeader: string | undefined = req.headers?.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Authentication token required.');
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new UnauthorizedException('Authentication token missing.');
    }

    if (isAdminOnly) {
      const claims = await this.tokenService.verifyAccessToken(token, ADMIN_AUDIENCE);
      if (claims.principalType !== 'ADMIN') {
        throw new ForbiddenException('Administrator principal required.');
      }
      const session = await this.prisma.adminSession.findUnique({
        where: { id: claims.sid },
        include: { admin: true },
      });
      if (!session || session.revokedAt || session.expiresAt <= new Date() || !session.admin?.isActive) {
        throw new UnauthorizedException('Admin session is inactive or revoked.');
      }
      req.admin = {
        id: session.admin.id,
        principalType: 'ADMIN',
        sid: session.id,
        email: session.admin.email,
        role: session.admin.role,
      };
      return true;
    }

    const claims = await this.tokenService.verifyAccessToken(token, USER_AUDIENCE);
    if (claims.principalType !== 'USER') {
      throw new ForbiddenException('User principal required.');
    }

    const session = await this.prisma.userSession.findUnique({
      where: { id: claims.sid },
      include: {
        user: {
          include: {
            userRoles: { where: { status: 'ACTIVE', revokedAt: null }, include: { role: true } },
          },
        },
      },
    });

    if (session?.user?.isSuspended) {
      throw new UnauthorizedException(ACCOUNT_BLOCKED_MESSAGE);
    }
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      !session.user ||
      session.user.isDeleted
    ) {
      throw new UnauthorizedException('Session expired, revoked, or account inactive.');
    }

    const activeRoles = session.user.userRoles.map((ur) => ur.role.code);
    if (activeRoles.length === 0) activeRoles.push('DEVOTEE');

    req.user = {
      id: session.user.id,
      principalType: 'USER',
      sid: session.id,
      roles: activeRoles,
      dharmaKarthaStatus: session.user.dharmaKarthaStatus,
      preferredLang: session.user.preferredLang,
    };
    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles || requiredRoles.length === 0) return true;

    const req = context.switchToHttp().getRequest();
    if (req.admin && requiredRoles.includes(req.admin.role)) return true;

    const userRoles: string[] = req.user?.roles || [];
    const hasRole = requiredRoles.some((role) => userRoles.includes(role));
    if (!hasRole) {
      throw new ForbiddenException('Insufficient role permissions.');
    }
    return true;
  }
}

@Injectable()
export class TempleOwnershipGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const allowedMembershipRoles = this.reflector.getAllAndOverride<string[]>(TEMPLE_ACCESS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!allowedMembershipRoles) return true;

    const req = context.switchToHttp().getRequest();
    if (req.admin) return true;

    const userId = req.user?.id;
    if (!userId) throw new UnauthorizedException('User authentication required.');

    const rawTempleId = req.params?.templeId || req.params?.id || req.body?.templeId || req.query?.templeId;
    const templeId = Number(rawTempleId);
    if (!templeId || isNaN(templeId)) {
      throw new ForbiddenException('Valid temple identifier required.');
    }

    const membership = await this.prisma.templeMembership.findUnique({
      where: { userId_templeId: { userId, templeId } },
    });

    if (!membership || membership.status !== 'APPROVED') {
      throw new ForbiddenException('Approved temple membership required for this operation.');
    }

    if (allowedMembershipRoles.length > 0 && !allowedMembershipRoles.includes(membership.role)) {
      throw new ForbiddenException('Temple membership role does not permit this operation.');
    }

    req.templeMembership = membership;
    return true;
  }
}
