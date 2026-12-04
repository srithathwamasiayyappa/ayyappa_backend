import { SetMetadata, createParamDecorator, ExecutionContext } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';
export const ROLES_KEY = 'roles';
export const ADMIN_ONLY_KEY = 'adminOnly';
export const TEMPLE_ACCESS_KEY = 'templeAccess';

export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);
export const AdminOnly = () => SetMetadata(ADMIN_ONLY_KEY, true);
export const TempleAccess = (...membershipRoles: string[]) =>
  SetMetadata(TEMPLE_ACCESS_KEY, membershipRoles);

export interface AuthenticatedUser {
  id: number;
  principalType: 'USER';
  sid: string;
  roles: string[];
  dharmaKarthaStatus: string;
  preferredLang: string;
}

export interface AuthenticatedAdmin {
  id: number;
  principalType: 'ADMIN';
  sid: string;
  email: string;
  role: string;
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const req = ctx.switchToHttp().getRequest();
    return req.user;
  },
);

export const CurrentAdmin = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedAdmin => {
    const req = ctx.switchToHttp().getRequest();
    return req.admin;
  },
);
