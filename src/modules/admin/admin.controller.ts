import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Req,
  NotFoundException,
  BadRequestException,
  UnauthorizedException,
  HttpException,
  HttpStatus
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { TranslationService } from './translation.service';
import { TemplesService } from '../temples/temples.service';
import { DharmaKarthaService } from '../dharma-kartha/dharma-kartha.service';
import { TokenService } from '../../common/security/token.service';
import { KeyedOtpManager } from '../auth/keyed-otp.manager';
import { EmailOtpService } from '../../common/email/email-otp.service';
import {
  AdminOnly,
  Public,
  CurrentAdmin,
  AuthenticatedAdmin,
} from '../../common/security/decorators';
import { Throttle } from '@nestjs/throttler';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { Request } from 'express';
import { PanchangamCalculator, CITIES } from '../panchangam/panchangam.calculator';

// In-Memory Rate Limiting for Admin Authentication (Anti-Brute Force)
const loginAttempts = new Map<string, { count: number; firstAttempt: number }>();
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

// Server-Side Active Session Registry (Task 3: Backend Session Invalidation)
export interface ActiveSession {
  adminId: number;
  email: string;
  role: string;
  createdAt: number;
  expiresAt: number;
}

const DEFAULT_CATEGORY_ARTWORKS: Record<string, string> = {
  pooja: '/images/categories/art-pooja-trans.png',
  'pooja-vidhanam': '/images/categories/art-pooja-trans.png',
  'poojalu-vrathaalu': '/images/categories/art-pooja-trans.png',
  stotras: '/images/categories/art-stotras-trans.png',
  'divine-stotras': '/images/categories/art-stotras-trans.png',
  'slogans-of-sri-ayyappa-swami': '/images/categories/art-stotras-trans.png',
  slokas: '/images/categories/art-slokas-trans.png',
  'daily-slokas': '/images/categories/art-slokas-trans.png',
  songs: '/images/categories/art-bhajans-trans.png',
  bhajans: '/images/categories/art-bhajans-trans.png',
  'bhajana-keerthanalu': '/images/categories/art-bhajans-trans.png',
  live: '/images/categories/art-live-trans.png',
  'live-streams': '/images/categories/art-live-trans.png',
  panchangam: '/images/categories/art-panchangam-trans.png',
  festivals: '/images/categories/art-stotras-trans.png',
  temples: '/images/categories/art-temples-trans.png',
  donations: '/images/categories/art-donations-trans.png',
  food: '/images/categories/art-food-trans.png',
};

function resolveCategoryCardArtwork(slug: string = '', title: string = '', parentSlug: string = '', displayOrder: number = 0): string {
  const s = `${slug} ${title}`.toLowerCase();
  if (s.includes('shiva-linga') || s.includes('simple') || s.includes('nithyapooja')) return '/images/pooja/pooja-card-1-ref.png';
  if (s.includes('subramanya') || s.includes('murugan') || s.includes('kartikeya')) return '/images/pooja/pooja-card-2-ref.png';
  if (s.includes('mantrapushpam') || s.includes('sharanu') || s.includes('slogans')) return '/images/pooja/pooja-card-3-ref.png';
  if (s.includes('harathi') || s.includes('deepa') || s.includes('mangala')) return '/images/pooja/pooja-card-4-ref.png';
  if (s.includes('ganapa') || s.includes('vignesh') || s.includes('gomatha')) return '/images/pooja/pooja-card-5-ref.png';
  if (s.includes('abhisheka') || s.includes('koodalmanikya') || s.includes('bilva') || s.includes('rudra')) return '/images/pooja/pooja-card-6-ref.png';
  if (/ayyap|sastha|padi|irumudi|maaladharan/.test(s)) return '/images/pooja/card-banner-ayyappa-hd.png';
  if (/ganesh|vinayak|chathurthi/.test(s)) return '/images/pooja/card-banner-ganapathi-hd.png';
  if (/devi|durga|lakshmi|suktha|lalitha|varalakshmi/.test(s)) return '/images/pooja/card-banner-lakshmi-hd.png';
  if (/venkat|vishnu|satyanarayana|srinivasa/.test(s)) return '/images/pooja/pooja-card-3-ref.png';
  if (/hanuman|anjaneya/.test(s)) return '/images/pooja/pooja-card-4-ref.png';

  const cardRefs = [
    '/images/pooja/pooja-card-1-ref.png',
    '/images/pooja/pooja-card-2-ref.png',
    '/images/pooja/pooja-card-3-ref.png',
    '/images/pooja/pooja-card-4-ref.png',
    '/images/pooja/pooja-card-5-ref.png',
    '/images/pooja/pooja-card-6-ref.png',
  ];
  return cardRefs[Math.abs(displayOrder || 0) % cardRefs.length] || '/images/pooja/pooja-card-1-ref.png';
}
export const activeAdminSessions = new Map<string, ActiveSession>();

@AdminOnly()
@Controller('admin')
export class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly translationService: TranslationService,
    private readonly templesService: TemplesService,
    private readonly dkService: DharmaKarthaService,
    private readonly tokenService: TokenService,
  ) { }

  // Dharma Kartha Temple Management Endpoints
  @Get('dharma-kartha/temples')
  async getDharmaKarthaTemples(@Query() query: any) {
    return this.dkService.getAllTemplesForAdmin(query);
  }

  @Put('dharma-kartha/temples/:id/review')
  async reviewDharmaKarthaTemple(
    @Param('id') id: string,
    @Body() body: any,
    @Req() req: Request,
  ) {
    const adminEmail = (req as any).user?.email || 'superadmin@saranamayyappa.in';
    return this.dkService.reviewTempleAsAdmin(parseInt(id, 10), body, adminEmail);
  }

  @Post('dharma-kartha/temples/:id/review')
  async reviewDharmaKarthaTemplePost(
    @Param('id') id: string,
    @Body() body: any,
    @Req() req: Request,
  ) {
    const adminEmail = (req as any).user?.email || 'superadmin@saranamayyappa.in';
    return this.dkService.reviewTempleAsAdmin(parseInt(id, 10), body, adminEmail);
  }

  // 1. Admin Authentication & Session Security (Bcrypt + Sliding-Window Rate Limiter + JWT + AdminSession)
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('auth/login')
  async login(@Body() body: { email?: string; password?: string }, @Req() req: Request) {
    if (!body.email || !body.password) {
      throw new BadRequestException('Email and password required');
    }

    const clientIp = (req.headers['x-forwarded-for'] as string) || req.socket?.remoteAddress || 'unknown';
    const rateLimitKey = `${clientIp}_${body.email.toLowerCase().trim()}`;
    const now = Date.now();

    const attempt = loginAttempts.get(rateLimitKey);
    if (attempt) {
      if (now - attempt.firstAttempt < LOCKOUT_WINDOW_MS) {
        if (attempt.count >= MAX_FAILED_ATTEMPTS) {
          const remainingMinutes = Math.ceil((LOCKOUT_WINDOW_MS - (now - attempt.firstAttempt)) / 60000);
          throw new HttpException(
            `Too many failed login attempts. Account locked for ${remainingMinutes} more minute(s) to protect administrative access.`,
            HttpStatus.TOO_MANY_REQUESTS
          );
        }
      } else {
        loginAttempts.delete(rateLimitKey);
      }
    }

    const admin = await this.prisma.adminUser.findUnique({
      where: { email: body.email.toLowerCase().trim() },
    });

    if (!admin || !admin.isActive) {
      const current = loginAttempts.get(rateLimitKey) || { count: 0, firstAttempt: now };
      current.count += 1;
      loginAttempts.set(rateLimitKey, current);

      throw new UnauthorizedException('Invalid administrative credentials or account suspended');
    }

    let isValid = false;
    if (admin.passwordHash.startsWith('$2')) {
      isValid = await bcrypt.compare(body.password, admin.passwordHash);
    } else {
      const sha = crypto.createHash('sha256').update(body.password).digest('hex');
      if (admin.passwordHash === sha) {
        isValid = true;
        const newSaltHash = await bcrypt.hash(body.password, 12);
        await this.prisma.adminUser.update({
          where: { id: admin.id },
          data: { passwordHash: newSaltHash },
        });
      }
    }

    if (!isValid) {
      const current = loginAttempts.get(rateLimitKey) || { count: 0, firstAttempt: now };
      current.count += 1;
      loginAttempts.set(rateLimitKey, current);

      throw new UnauthorizedException('Invalid administrative credentials');
    }

    loginAttempts.delete(rateLimitKey);

    await this.prisma.adminUser.update({
      where: { id: admin.id },
      data: { lastLoginAt: new Date() },
    });

    try {
      await this.prisma.adminAuditLog.create({
        data: {
          adminId: admin.id,
          action: 'ADMIN_LOGIN_SUCCESS',
          targetType: 'AdminSession',
          detailsJson: JSON.stringify({ email: admin.email, role: admin.role, ip: clientIp }),
        },
      });
    } catch { }

    const session = await this.tokenService.issueAdminSession(admin.id, admin.role);

    return {
      success: true,
      token: session.accessToken,
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      expiresIn: session.expiresIn,
      admin: {
        id: admin.id,
        email: admin.email,
        fullName: admin.fullName,
        role: admin.role,
      },
    };
  }

  @Public()
  @Post('auth/refresh')
  async refreshAdminSession(@Body() body: { refreshToken?: string }) {
    if (!body?.refreshToken) {
      throw new BadRequestException('Refresh token is required.');
    }
    const session = await this.tokenService.rotateAdminRefreshToken(body.refreshToken);
    return {
      success: true,
      token: session.accessToken,
      ...session,
    };
  }

  // 1b. Backend-Enforced Session Revocation (Logout)
  @Post('auth/logout')
  async logout(@CurrentAdmin() admin: AuthenticatedAdmin) {
    if (admin?.sid) {
      await this.tokenService.revokeAdminSession(admin.sid);
    }
    try {
      await this.prisma.adminAuditLog.create({
        data: {
          adminId: admin.id,
          action: 'ADMIN_SESSION_REVOKED_LOGOUT',
          targetType: 'AdminSession',
          detailsJson: JSON.stringify({ email: admin.email, revokedAt: new Date().toISOString() }),
        },
      });
    } catch { }
    return { success: true, message: 'Server session revoked and invalidated successfully' };
  }

  // 1c. Server-Side Session Verification
  @Post('auth/verify-session')
  async verifySession(@CurrentAdmin() admin: AuthenticatedAdmin) {
    return {
      valid: true,
      admin: {
        id: admin.id,
        email: admin.email,
        role: admin.role,
      },
    };
  }

  // 2. Dynamic Admin Profile
  @Get('profile')
  async getProfile(@CurrentAdmin() admin: AuthenticatedAdmin) {
    try {
      const dbAdmin = await this.prisma.adminUser.findUnique({
        where: { id: admin.id },
      });
      if (dbAdmin) {
        return {
          id: dbAdmin.id,
          email: dbAdmin.email,
          fullName: dbAdmin.fullName,
          role: dbAdmin.role,
        };
      }
    } catch { }
    return {
      id: admin.id,
      email: admin.email,
      fullName: 'Administrator',
      role: admin.role,
    };
  }

  @Put('profile')
  async updateProfile(@Body() body: { id?: number; fullName?: string; email?: string }) {
    if (!body.id) throw new BadRequestException('Admin ID required');
    const updated = await this.prisma.adminUser.update({
      where: { id: body.id },
      data: {
        fullName: body.fullName,
        email: body.email ? body.email.toLowerCase().trim() : undefined
      }
    });

    return { success: true, admin: updated };
  }

  @Post('profile/send-password-otp')
  async sendAdminPasswordOtp(
    @CurrentAdmin() principal: AuthenticatedAdmin,
    @Body() body: { id?: number },
  ) {
    const adminId = principal?.id || Number(body?.id);
    if (!adminId) throw new BadRequestException('Admin profile ID is required.');
    const admin = await this.prisma.adminUser.findUnique({ where: { id: adminId } });
    if (!admin || !admin.email) throw new NotFoundException('Admin email not found.');

    const challengeKey = `admin_pw:${admin.id}`;
    const cooldown = KeyedOtpManager.getRemainingCooldown(challengeKey);
    if (cooldown > 0) {
      throw new BadRequestException(`Please wait ${cooldown} seconds before requesting a new OTP.`);
    }

    const crypto = require('crypto');
    const otp = crypto.randomInt(100000, 1000000).toString();
    KeyedOtpManager.saveChallenge(challengeKey, otp);
    await EmailOtpService.sendPasswordRecoveryOtpEmail(admin.email, otp, admin.fullName);

    return {
      success: true,
      message: `Verification OTP sent to ${admin.email}.`,
      email: admin.email,
    };
  }

  @Post('profile/verify-password-otp')
  async verifyAdminPasswordOtp(
    @CurrentAdmin() principal: AuthenticatedAdmin,
    @Body() body: { id?: number; otp?: string },
  ) {
    const adminId = principal?.id || Number(body?.id);
    if (!adminId) throw new BadRequestException('Admin profile ID is required.');
    const otp = String(body?.otp || '').trim();
    if (otp.length !== 6) {
      throw new BadRequestException('Please enter the 6-digit email OTP.');
    }

    const challengeKey = `admin_pw:${adminId}`;
    const check = KeyedOtpManager.verify(challengeKey, otp);
    if (!check.valid) {
      throw new BadRequestException(check.reason || 'Invalid or expired OTP.');
    }

    const crypto = require('crypto');
    const verificationToken = crypto.randomBytes(24).toString('hex');
    KeyedOtpManager.saveChallenge(`admin_pw_verified:${adminId}`, verificationToken);

    return {
      success: true,
      verified: true,
      verificationToken,
      message: 'Email OTP verified. You may now update your password.',
    };
  }

  @Put('profile/change-password')
  async changePassword(
    @CurrentAdmin() principal: AuthenticatedAdmin,
    @Body() body: { id?: number; newPassword?: string; verificationToken?: string },
  ) {
    const adminId = principal?.id || Number(body?.id);
    if (!adminId || !body.newPassword || !body.verificationToken) {
      throw new BadRequestException('Email OTP verification and new password are required');
    }
    if (body.newPassword.length < 8) {
      throw new BadRequestException('New password must be at least 8 characters long');
    }

    const admin = await this.prisma.adminUser.findUnique({ where: { id: adminId } });
    if (!admin) throw new NotFoundException('Admin profile not found');

    const tokenCheck = KeyedOtpManager.verify(`admin_pw_verified:${admin.id}`, String(body.verificationToken).trim());
    if (!tokenCheck.valid) {
      throw new BadRequestException(tokenCheck.reason || 'Email OTP verification expired. Please verify OTP again.');
    }

    const newHash = await bcrypt.hash(body.newPassword, 12);
    await this.prisma.adminUser.update({
      where: { id: admin.id },
      data: { passwordHash: newHash },
    });

    return { success: true, message: 'Password updated successfully' };
  }

  // 3. Languages CRUD
  @Get('languages')
  async getLanguages() {
    try {
      let list: any[] = [];
      try {
        list = await this.prisma.language.findMany({
          include: { _count: { select: { contentTranslations: true } } }
        });
      } catch (countErr: any) {
        console.warn('[Admin] getLanguages with count failed, falling back to simple findMany:', countErr?.message || countErr);
        list = await this.prisma.language.findMany();
      }

      // Dynamic native names from database app settings
      const nativeSettings = await this.prisma.appSetting.findMany({
        where: { key: { startsWith: 'lang_native_' } }
      }).catch(() => []);
      const dynamicNativeMap: Record<string, string> = {};
      for (const s of nativeSettings) {
        const c = s.key.replace('lang_native_', '');
        dynamicNativeMap[c] = s.value;
      }

      const defaultNativeNames: Record<string, string> = {
        te: 'తెలుగు', kn: 'ಕನ್ನಡ', en: 'English', ta: 'தமிழ்', hi: 'हिन्दी', ml: 'മലയാളം'
      };

      if (!list || list.length === 0) {
        return [
          { id: 1, code: 'te', name: 'Telugu', nativeName: 'తెలుగు', direction: 'LTR', isDefault: true, status: 'ACTIVE', translationCount: 0 },
          { id: 2, code: 'en', name: 'English', nativeName: 'English', direction: 'LTR', isDefault: false, status: 'ACTIVE', translationCount: 0 },
          { id: 3, code: 'ta', name: 'Tamil', nativeName: 'தமிழ்', direction: 'LTR', isDefault: false, status: 'ACTIVE', translationCount: 0 },
          { id: 4, code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ', direction: 'LTR', isDefault: false, status: 'ACTIVE', translationCount: 0 },
          { id: 5, code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', direction: 'LTR', isDefault: false, status: 'ACTIVE', translationCount: 0 },
          { id: 6, code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം', direction: 'LTR', isDefault: false, status: 'ACTIVE', translationCount: 0 }
        ];
      }

      return list.map(l => ({
        id: l.id,
        code: l.code,
        name: l.name,
        nativeName: dynamicNativeMap[l.code] || defaultNativeNames[l.code] || (l as any).nativeName || l.name,
        direction: 'LTR',
        isDefault: l.code === 'te',
        status: 'ACTIVE',
        translationCount: (l as any)._count?.contentTranslations ?? 0,
        createdAt: l.createdAt,
        updatedAt: l.updatedAt
      }));
    } catch (err: any) {
      console.error('[Admin] getLanguages fatal error:', err?.message || err);
      return [
        { id: 1, code: 'te', name: 'Telugu', nativeName: 'తెలుగు', direction: 'LTR', isDefault: true, status: 'ACTIVE', translationCount: 0 },
        { id: 2, code: 'en', name: 'English', nativeName: 'English', direction: 'LTR', isDefault: false, status: 'ACTIVE', translationCount: 0 },
        { id: 3, code: 'ta', name: 'Tamil', nativeName: 'தமிழ்', direction: 'LTR', isDefault: false, status: 'ACTIVE', translationCount: 0 },
        { id: 4, code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ', direction: 'LTR', isDefault: false, status: 'ACTIVE', translationCount: 0 },
        { id: 5, code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', direction: 'LTR', isDefault: false, status: 'ACTIVE', translationCount: 0 },
        { id: 6, code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം', direction: 'LTR', isDefault: false, status: 'ACTIVE', translationCount: 0 }
      ];
    }
  }

  @Post('languages')
  async createLanguage(@Body() body: { code: string; name: string; nativeName?: string }) {
    if (!body.code || !body.name) throw new BadRequestException('Code and name required');
    const code = body.code.toLowerCase().trim();
    const existing = await this.prisma.language.findUnique({ where: { code } });
    if (existing) throw new BadRequestException(`Language '${code}' already exists`);

    const created = await this.prisma.language.create({
      data: { code, name: body.name.trim() }
    });

    if (body.nativeName && body.nativeName.trim()) {
      const settingKey = `lang_native_${code}`;
      await this.prisma.appSetting.upsert({
        where: { key: settingKey },
        update: { value: body.nativeName.trim(), description: `Native name for ${code}` },
        create: { key: settingKey, value: body.nativeName.trim(), description: `Native name for ${code}` },
      }).catch(() => { });
    }

    return { success: true, data: created };
  }

  @Put('languages/:id')
  async updateLanguage(@Param('id') id: string, @Body() body: { name?: string; code?: string; nativeName?: string }) {
    const numId = parseInt(id, 10);
    const existing = await this.prisma.language.findUnique({ where: { id: numId } });
    if (!existing) throw new NotFoundException('Language not found');

    const updateData: any = {};
    if (body.name && body.name.trim()) updateData.name = body.name.trim();
    if (body.code && body.code.trim()) updateData.code = body.code.toLowerCase().trim();

    const updated = await this.prisma.language.update({
      where: { id: numId },
      data: updateData
    });

    const targetCode = (updateData.code || existing.code).toLowerCase().trim();
    if (body.nativeName !== undefined && body.nativeName !== null) {
      const settingKey = `lang_native_${targetCode}`;
      await this.prisma.appSetting.upsert({
        where: { key: settingKey },
        update: { value: body.nativeName.trim(), description: `Native name for ${targetCode}` },
        create: { key: settingKey, value: body.nativeName.trim(), description: `Native name for ${targetCode}` },
      }).catch(() => { });
    }

    return { success: true, data: { ...updated, nativeName: body.nativeName || existing.name } };
  }

  @Delete('languages/:id')
  async deleteLanguage(@Param('id') id: string) {
    const numId = parseInt(id, 10);
    const existing = await this.prisma.language.findUnique({
      where: { id: numId },
      include: { _count: { select: { contentTranslations: true } } }
    });
    if (!existing) throw new NotFoundException('Language not found');
    if (['te', 'kn', 'en'].includes(existing.code)) {
      throw new BadRequestException(`Core language '${existing.name}' is protected`);
    }
    if (existing._count.contentTranslations > 0) {
      throw new BadRequestException(`Cannot delete: Language has active translations`);
    }
    await this.prisma.language.delete({ where: { id: numId } });
    return { success: true };
  }


  // Synchronize dynamic category_services into content_categories root records
  private async syncCategoryServicesToContentCategories(): Promise<void> {
    try {
      let services: any[] = [];
      const sSetting = await this.prisma.appSetting.findUnique({ where: { key: 'category_services' } });
      if (sSetting?.value) {
        try { services = JSON.parse(sSetting.value); } catch (_) { }
      }
      if (!Array.isArray(services) || services.length === 0) return;

      for (const service of services) {
        const slug = (service.serviceId || service.id || '').trim();
        if (!slug) continue;

        const existing = await this.prisma.contentCategory.findFirst({
          where: {
            OR: [
              { slug: slug },
              ...(isNaN(Number(slug)) ? [] : [{ id: Number(slug) }])
            ]
          },
          include: { translations: true }
        });

        if (!existing) {
          const title = (service.title || slug).trim();
          const desc = (service.sub || '').trim();
          let languages = await this.prisma.language.findMany().catch(() => []);
          const transData = languages.length > 0
            ? languages.map(l => ({ languageId: l.id, title, description: desc }))
            : [
              { languageId: 1, title, description: desc },
              { languageId: 2, title, description: desc }
            ];

          await this.prisma.contentCategory.create({
            data: {
              slug: slug,
              parentId: null,
              displayOrder: parseInt(service.displayOrder, 10) || 0,
              isAudio: false,
              isArchived: false,
              translations: {
                create: transData
              }
            }
          });
        }
      }
    } catch (err: any) {
      console.warn('[Admin] syncCategoryServicesToContentCategories notice:', err?.message || err);
    }
  }

  // 4. Categories Management (Root categories: parentId == null)
  @Get('categories')
  async getCategories(
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
    @Query('search') search?: string,
    @Query('lang') lang: string = 'te',
    @Query('archived') archived?: string,
    @Query('isAudio') isAudio?: string,
    @Query('sortBy') sortBy: string = 'displayOrder',
    @Query('sortOrder') sortOrder: string = 'asc'
  ) {
    await this.syncCategoryServicesToContentCategories();
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const take = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const skip = (pageNum - 1) * take;

    const where: any = {
      parentId: null, // Root categories
      isArchived: archived === 'true'
    };

    if (isAudio !== undefined && isAudio !== '') {
      where.isAudio = isAudio === 'true';
    }

    if (search && search.trim() !== '') {
      where.AND = [
        {
          OR: [
            { slug: { contains: search.trim() } },
            { translations: { some: { title: { contains: search.trim() } } } }
          ]
        }
      ];
    }

    const orderBy: any = {};
    if (['displayOrder', 'createdAt', 'updatedAt', 'id'].includes(sortBy)) {
      orderBy[sortBy] = sortOrder === 'desc' ? 'desc' : 'asc';
    } else {
      orderBy.displayOrder = 'asc';
    }

    let totalRecords = 0;
    let items: any[] = [];

    try {
      [totalRecords, items] = await Promise.all([
        this.prisma.contentCategory.count({ where }),
        this.prisma.contentCategory.findMany({
          where,
          skip,
          take,
          orderBy,
          include: {
            translations: { include: { language: true } },
            subcategories: true,
            devotionalContents: true,
          }
        })
      ]);
    } catch (err: any) {
      console.warn('[Admin] getCategories query with all relations failed, falling back to core query:', err?.message || err);
      try {
        [totalRecords, items] = await Promise.all([
          this.prisma.contentCategory.count({ where: { parentId: null } }),
          this.prisma.contentCategory.findMany({
            where: { parentId: null },
            skip,
            take,
            orderBy: { displayOrder: 'asc' },
            include: {
              translations: { include: { language: true } },
              subcategories: true,
            }
          })
        ]);
      } catch (err2: any) {
        console.error('[Admin] getCategories fallback also failed:', err2?.message || err2);
      }
    }

    const totalPages = Math.ceil(totalRecords / take);

    let servicesMap: Record<string, any> = {};
    try {
      const sSetting = await this.prisma.appSetting.findUnique({ where: { key: 'category_services' } });
      if (sSetting?.value) {
        const list = JSON.parse(sSetting.value);
        if (Array.isArray(list)) {
          list.forEach((s: any) => {
            if (s.id) servicesMap[s.id] = s;
            if (s.serviceId) servicesMap[s.serviceId] = s;
          });
        }
      }
    } catch (_) { }

    const formatted = items.map(cat => {
      const preferred = cat.translations?.find((t: any) => t?.language?.code === lang) || cat.translations?.[0];
      const sInfo = servicesMap[cat.slug] || servicesMap[String(cat.id)] || {};
      const catArtwork = sInfo.artwork || DEFAULT_CATEGORY_ARTWORKS[cat.slug] || '';
      const catSub = sInfo.sub || preferred?.description || '';
      const subCount = Array.isArray(cat.subcategories) ? cat.subcategories.length : 0;
      const devCount = Array.isArray(cat.devotionalContents) ? cat.devotionalContents.length : 0;

      return {
        id: String(cat.id),
        slug: cat.slug,
        displayOrder: cat.displayOrder ?? 0,
        isAudio: Boolean(cat.isAudio),
        isArchived: Boolean(cat.isArchived),
        title: preferred ? preferred.title : cat.slug,
        subtitle: catSub,
        description: preferred?.description || catSub,
        imageUrl: catArtwork,
        artwork: catArtwork,
        subcategoriesCount: subCount,
        devotionalCount: devCount,
        createdAt: cat.createdAt,
        updatedAt: cat.updatedAt
      };
    });

    return {
      data: formatted,
      meta: {
        page: pageNum,
        limit: take,
        totalRecords,
        totalPages,
        hasNextPage: pageNum < totalPages,
        hasPreviousPage: pageNum > 1
      }
    };
  }

  @Post('categories')
  async createCategory(@Body() body: { title: string; slug: string; isAudio: boolean; description?: string; lang?: string; parentId?: number; imageUrl?: string }) {
    const defaultLang = await this.prisma.language.findFirst({ where: { code: body.lang || 'te' } })
      || await this.prisma.language.findFirst();

    if (!defaultLang) throw new NotFoundException('No language found in database');

    const created = await this.prisma.contentCategory.create({
      data: {
        slug: body.slug || `category-${Date.now()}`,
        isAudio: Boolean(body.isAudio),
        parentId: body.parentId ? Number(body.parentId) : null,
        isArchived: false,
        translations: {
          create: {
            languageId: defaultLang.id,
            title: body.title,
            description: body.description || ''
          }
        }
      }
    });

    if (body.imageUrl) {
      let finalImg = body.imageUrl.trim();
      if (finalImg.startsWith('data:image/')) {
        finalImg = this.saveBase64Image(finalImg, 'subcategory');
      }
      try {
        const setting = await this.prisma.appSetting.findUnique({ where: { key: 'subcategory_images' } });
        let map: Record<string, string> = {};
        if (setting && setting.value) {
          try { map = JSON.parse(setting.value); } catch { }
        }
        map[String(created.id)] = finalImg;
        map[created.slug] = finalImg;
        await this.prisma.appSetting.upsert({
          where: { key: 'subcategory_images' },
          update: { value: JSON.stringify(map) },
          create: { key: 'subcategory_images', value: JSON.stringify(map), description: 'Custom Subcategory Images Map' }
        });
      } catch (_) { }
    }

    const rawDeity = (body as any).deityId || (body as any).deity;
    if (rawDeity) {
      try {
        const deitySetting = await this.prisma.appSetting.findUnique({ where: { key: 'subcategory_deities' } });
        let map: Record<string, string> = {};
        if (deitySetting && deitySetting.value) {
          try { map = JSON.parse(deitySetting.value); } catch { }
        }
        map[String(created.id)] = String(rawDeity).trim();
        map[created.slug] = String(rawDeity).trim();
        await this.prisma.appSetting.upsert({
          where: { key: 'subcategory_deities' },
          update: { value: JSON.stringify(map) },
          create: { key: 'subcategory_deities', value: JSON.stringify(map), description: 'Subcategory Deity Association Map' }
        });
      } catch (_) { }
    }

    if ((body as any).status) {
      try {
        const statusSetting = await this.prisma.appSetting.findUnique({ where: { key: 'subcategory_statuses' } });
        let map: Record<string, string> = {};
        if (statusSetting && statusSetting.value) {
          try { map = JSON.parse(statusSetting.value); } catch { }
        }
        const cleanStatus = ['active', 'coming_soon', 'inactive'].includes((body as any).status) ? (body as any).status : 'active';
        map[String(created.id)] = cleanStatus;
        map[created.slug] = cleanStatus;
        await this.prisma.appSetting.upsert({
          where: { key: 'subcategory_statuses' },
          update: { value: JSON.stringify(map) },
          create: { key: 'subcategory_statuses', value: JSON.stringify(map), description: 'Subcategory Statuses Map' }
        });
      } catch (_) { }
    }

    return { success: true, data: { id: String(created.id), ...body } };
  }

  @Put('categories/:id')
  async updateCategory(@Param('id') id: string, @Body() body: any) {
    const numId = parseInt(id, 10);
    const existing = await this.prisma.contentCategory.findUnique({
      where: { id: numId },
      include: { translations: true }
    });

    if (!existing) throw new NotFoundException(`Category ${id} not found`);

    await this.prisma.contentCategory.update({
      where: { id: numId },
      data: {
        slug: body.slug || existing.slug,
        isAudio: body.isAudio !== undefined ? Boolean(body.isAudio) : existing.isAudio,
        parentId: body.parentId !== undefined ? (body.parentId ? Number(body.parentId) : null) : existing.parentId
      }
    });

    if (body.imageUrl !== undefined && body.imageUrl !== null) {
      let finalImg = String(body.imageUrl).trim();
      if (finalImg.startsWith('data:image/')) {
        finalImg = this.saveBase64Image(finalImg, 'subcategory');
      }
      try {
        const setting = await this.prisma.appSetting.findUnique({ where: { key: 'subcategory_images' } });
        let map: Record<string, string> = {};
        if (setting && setting.value) {
          try { map = JSON.parse(setting.value); } catch { }
        }
        map[String(numId)] = finalImg;
        map[existing.slug] = finalImg;
        if (body.slug && body.slug !== existing.slug) map[body.slug] = finalImg;
        await this.prisma.appSetting.upsert({
          where: { key: 'subcategory_images' },
          update: { value: JSON.stringify(map) },
          create: { key: 'subcategory_images', value: JSON.stringify(map), description: 'Custom Subcategory Images Map' }
        });
      } catch (err) {
        console.warn('Could not save subcategory image:', err);
      }
    }

    const rawDeity = (body as any).deityId || (body as any).deity;
    if (rawDeity) {
      try {
        const deitySetting = await this.prisma.appSetting.findUnique({ where: { key: 'subcategory_deities' } });
        let map: Record<string, string> = {};
        if (deitySetting && deitySetting.value) {
          try { map = JSON.parse(deitySetting.value); } catch { }
        }
        map[String(numId)] = String(rawDeity).trim();
        map[existing.slug] = String(rawDeity).trim();
        if (body.slug && body.slug !== existing.slug) map[body.slug] = String(rawDeity).trim();
        await this.prisma.appSetting.upsert({
          where: { key: 'subcategory_deities' },
          update: { value: JSON.stringify(map) },
          create: { key: 'subcategory_deities', value: JSON.stringify(map), description: 'Subcategory Deity Association Map' }
        });
      } catch (err) {
        console.warn('Could not save subcategory deity association:', err);
      }
    }

    if (body.status !== undefined && body.status !== null) {
      try {
        const statusSetting = await this.prisma.appSetting.findUnique({ where: { key: 'subcategory_statuses' } });
        let map: Record<string, string> = {};
        if (statusSetting && statusSetting.value) {
          try { map = JSON.parse(statusSetting.value); } catch { }
        }
        const cleanStatus = ['active', 'coming_soon', 'inactive'].includes(body.status) ? body.status : 'active';
        map[String(numId)] = cleanStatus;
        map[existing.slug] = cleanStatus;
        if (body.slug && body.slug !== existing.slug) map[body.slug] = cleanStatus;
        await this.prisma.appSetting.upsert({
          where: { key: 'subcategory_statuses' },
          update: { value: JSON.stringify(map) },
          create: { key: 'subcategory_statuses', value: JSON.stringify(map), description: 'Subcategory Statuses Map' }
        });
      } catch (err) {
        console.warn('Could not save subcategory status:', err);
      }
    }

    if (body.title) {
      const targetLang = await this.prisma.language.findFirst({ where: { code: body.lang || 'te' } })
        || await this.prisma.language.findFirst();

      if (targetLang) {
        const tr = existing.translations.find(t => t.languageId === targetLang.id);
        if (tr) {
          await this.prisma.contentTranslation.update({
            where: { id: tr.id },
            data: {
              title: body.title,
              description: body.description !== undefined ? body.description : tr.description
            }
          });
        } else {
          await this.prisma.contentTranslation.create({
            data: {
              categoryId: numId,
              languageId: targetLang.id,
              title: body.title,
              description: body.description || ''
            }
          });
        }
      }
    }

    return { success: true };
  }

  @Post('categories/:id/image')
  @Post('subcategories/:id/image')
  async uploadSubcategoryImage(
    @Param('id') id: string,
    @Body() body: { image: string }
  ) {
    if (!body || !body.image) throw new BadRequestException('Image payload required');
    let finalUrl = body.image.trim();
    if (finalUrl.startsWith('data:image/')) {
      finalUrl = this.saveBase64Image(finalUrl, 'subcategory');
    }
    const setting = await this.prisma.appSetting.findUnique({ where: { key: 'subcategory_images' } });
    let map: Record<string, string> = {};
    if (setting && setting.value) {
      try { map = JSON.parse(setting.value); } catch { }
    }
    map[id] = finalUrl;
    await this.prisma.appSetting.upsert({
      where: { key: 'subcategory_images' },
      update: { value: JSON.stringify(map) },
      create: { key: 'subcategory_images', value: JSON.stringify(map), description: 'Custom Subcategory Images Map' }
    });
    return { success: true, imageUrl: finalUrl };
  }


  @Delete('categories/:id')
  async archiveCategory(@Param('id') id: string) {
    const numId = parseInt(id, 10);
    const existing = await this.prisma.contentCategory.findUnique({ where: { id: numId } });
    if (!existing) throw new NotFoundException(`Category #${id} not found`);

    if (existing.parentId === null && numId <= 9) {
      throw new BadRequestException(`Category #${numId} is a protected core root category`);
    }

    await this.prisma.contentCategory.update({
      where: { id: numId },
      data: { isArchived: true }
    });

    return { success: true, message: `Category #${numId} safely archived.` };
  }

  @Post('categories/batch-delete')
  async batchDeleteCategories(@Body() body: { ids: (number | string)[] }) {
    if (!body || !body.ids || !Array.isArray(body.ids) || body.ids.length === 0) {
      throw new BadRequestException('No category IDs provided for batch deletion');
    }
    const numIds = body.ids.map(id => Number(id)).filter(id => !isNaN(id));
    const result = await this.prisma.contentCategory.updateMany({
      where: { id: { in: numIds } },
      data: { isArchived: true }
    });
    return {
      success: true,
      count: result.count,
      message: `${result.count} record(s) safely archived in database.`
    };
  }

  // 4b. Category Tree & Parents Lookup
  @Get('categories/parents')
  async getParentCategoriesLookup(@Query('lang') lang: string = 'te') {
    const targetLang = (lang || 'te').toLowerCase().trim();

    // Canonical 9 sacred sanctum services mapping
    const CANONICAL_MAP: { [key: string]: { canonicalKey: string; order: number; titles: { [l: string]: string } } } = {
      'pooja': { canonicalKey: 'pooja', order: 1, titles: { te: 'పూజా విధానము', en: 'Pooja Vidhanam', kn: 'ಪೂಜಾ ವಿಧಾನ', ta: 'பூஜா விதானம்', hi: 'पूजा विधान' } },
      'pooja-vidhanam': { canonicalKey: 'pooja', order: 1, titles: { te: 'పూజా విధానము', en: 'Pooja Vidhanam', kn: 'ಪೂಜಾ ವಿಧಾನ', ta: 'பூஜா விதானம்', hi: 'पूजा विधान' } },
      'stotras': { canonicalKey: 'stotras', order: 2, titles: { te: 'దివ్య స్తోత్రాలు', en: 'Divine Stotras', kn: 'ದಿವ್ಯ ಸ್ತೋತ್ರಗಳು', ta: 'திவ்ய ஸ்தோத்திரங்கள்', hi: 'दिव्य स्तोत्र' } },
      'divine-stotras': { canonicalKey: 'stotras', order: 2, titles: { te: 'దివ్య స్తోత్రాలు', en: 'Divine Stotras', kn: 'ದಿವ್ಯ ಸ್ತೋತ್ರಗಳು', ta: 'திவ்ய ஸ்தோத்திரங்கள்', hi: 'दिव्य स्तोत्र' } },
      'slokas': { canonicalKey: 'slokas', order: 3, titles: { te: 'నిత్య శ్లోకాలు', en: 'Daily Slokas', kn: 'ನಿತ್ಯ ಶ್ಲೋಕಗಳು', ta: 'நித்ய ஸ்லோகங்கள்', hi: 'नित्य श्लोक' } },
      'daily-slokas': { canonicalKey: 'slokas', order: 3, titles: { te: 'నిత్య శ్లోకాలు', en: 'Daily Slokas', kn: 'ನಿತ್ಯ ಶ್ಲೋಕಗಳು', ta: 'நித்ய ஸ்லோகங்கள்', hi: 'नित्य श्लोक' } },
      'songs': { canonicalKey: 'songs', order: 4, titles: { te: 'భజనలు & కీర్తనలు', en: 'Bhajans & Songs', kn: 'ಭಜನೆಗಳು & ಕೀರ್ತನೆಗಳು', ta: 'பஜனைகள் & பாடல்கள்', hi: 'भजन एवं कीर्तन' } },
      'bhajans': { canonicalKey: 'songs', order: 4, titles: { te: 'భజనలు & కీర్తనలు', en: 'Bhajans & Songs', kn: 'ಭಜನೆಗಳು & ಕೀರ್ತನೆಗಳು', ta: 'பஜனைகள் & பாடல்கள்', hi: 'भजन एवं कीर्तन' } },
      'live-streams': { canonicalKey: 'live-streams', order: 5, titles: { te: 'ప్రత్యక్ష దర్శనం', en: 'Live Darshan', kn: 'ಲೈವ್ ದರ್ಶನ', ta: 'நேரலை தரிசனம்', hi: 'लाइव दर्शन' } },
      'live-darshan': { canonicalKey: 'live-streams', order: 5, titles: { te: 'ప్రత్యక్ష దర్శనం', en: 'Live Darshan', kn: 'ಲೈವ್ ದರ್ಶನ', ta: 'நேரலை தரிசனம்', hi: 'लाइव दर्शन' } },
      'darshan': { canonicalKey: 'live-streams', order: 5, titles: { te: 'ప్రత్యక్ష దర్శనం', en: 'Live Darshan', kn: 'ಲೈವ್ ದರ್ಶನ', ta: 'நேரலை தரிசனம்', hi: 'लाइव दर्शन' } },
      'panchangam': { canonicalKey: 'panchangam', order: 6, titles: { te: 'పంచాంగం', en: 'Panchangam', kn: 'ಪಂಚಾಂಗ', ta: 'பஞ்சாங்கம்', hi: 'पंचांग' } },
      'festivals': { canonicalKey: 'festivals', order: 7, titles: { te: 'ఆలయ ఉత్సవాలు', en: 'Temple Festivals', kn: 'ದೇವಾಲಯ ಉತ್ಸವಗಳು', ta: 'திருவிழாக்கள்', hi: 'मंदिर उत्सव' } },
      'temple-festivals': { canonicalKey: 'festivals', order: 7, titles: { te: 'ఆలయ ఉత్సవాలు', en: 'Temple Festivals', kn: 'ದೇವಾಲಯ ಉತ್ಸವಗಳು', ta: 'திருவிழாக்கள்', hi: 'मंदिर उत्सव' } },
      'temples': { canonicalKey: 'temples', order: 8, titles: { te: 'పుణ్యక్షేత్రాలు', en: 'Sacred Temples', kn: 'ಪುಣ್ಯಕ್ಷೇತ್ರಗಳು', ta: 'புண்ணிய தலங்கள்', hi: 'पुण्य क्षेत्र व मंदिर' } },
      'sacred-temples': { canonicalKey: 'temples', order: 8, titles: { te: 'పుణ్యక్షేత్రాలు', en: 'Sacred Temples', kn: 'ಪುಣ್ಯಕ್ಷೇತ್ರಗಳು', ta: 'புண்ணிய தலங்கள்', hi: 'पुण्य क्षेत्र व मंदिर' } },
      'donations': { canonicalKey: 'donations', order: 9, titles: { te: 'అన్నదాన సేవ', en: 'Annadanam Seva', kn: 'ಅನ್ನದಾನ ಸೇವೆ', ta: 'அன்னதான சேவை', hi: 'अन्नदान सेवा' } },
      'annadanam-seva': { canonicalKey: 'donations', order: 9, titles: { te: 'అన్నదాన సేవ', en: 'Annadanam Seva', kn: 'ಅನ್ನದಾನ ಸೇವೆ', ta: 'அன்னதான சேவை', hi: 'अन्नदान सेवा' } },
      'annadanam': { canonicalKey: 'donations', order: 9, titles: { te: 'అన్నదాన సేవ', en: 'Annadanam Seva', kn: 'ಅನ್ನದಾನ ಸೇವೆ', ta: 'அன்னதான சேவை', hi: 'अन्नदान सेवा' } }
    };

    let categories: any[] = [];
    try {
      categories = await this.prisma.contentCategory.findMany({
        where: { parentId: null, isArchived: false },
        orderBy: { displayOrder: 'asc' },
        include: {
          translations: { include: { language: true } }
        }
      });
    } catch (e) {
      console.warn('[Admin] Parent categories lookup error:', e);
    }

    const seenCanonicals = new Set<string>();
    const result: any[] = [];

    if (categories && categories.length > 0) {
      for (const c of categories) {
        const slug = (c.slug || '').toLowerCase().trim();
        // Ignore calendar / dates non-category rows
        if (slug.includes('dates') || slug.includes('nakshatra') || slug.includes('opening')) continue;

        const canonical = CANONICAL_MAP[slug];
        if (!canonical) continue;
        if (seenCanonicals.has(canonical.canonicalKey)) continue;
        seenCanonicals.add(canonical.canonicalKey);

        const match = c.translations?.find((t: any) => t.language?.code === targetLang) || c.translations?.[0];
        const displayTitle = match?.title || canonical.titles[targetLang] || canonical.titles['en'] || c.slug;

        // Dynamic subcategory count across direct children and nested category items
        let count = 0;
        try {
          const childCats = await this.prisma.contentCategory.findMany({
            where: { parentId: c.id, isArchived: false },
            select: { id: true }
          });
          const allFamilyIds = [c.id, ...childCats.map(ch => ch.id)];
          count = await this.prisma.contentCategory.count({
            where: { parentId: { in: allFamilyIds }, isArchived: false }
          });
        } catch (_) { }

        result.push({
          id: c.id,
          slug: c.slug,
          title: displayTitle,
          parentId: c.parentId,
          order: canonical.order,
          subcategoriesCount: count
        });
      }
    }

    // Ensure all 9 canonical sanctum parent categories exist
    const missingKeys = ['pooja', 'stotras', 'slokas', 'songs', 'live-streams', 'panchangam', 'festivals', 'temples', 'donations'];
    for (const mKey of missingKeys) {
      if (!seenCanonicals.has(mKey)) {
        const info = CANONICAL_MAP[mKey];
        if (info) {
          result.push({
            id: info.order,
            slug: mKey,
            title: info.titles[targetLang] || info.titles['en'] || mKey,
            parentId: null,
            order: info.order,
            subcategoriesCount: 0
          });
        }
      }
    }

    result.sort((a, b) => (a.order || 0) - (b.order || 0));
    return result;
  }

  // 5. Subcategories CRUD (Items based on categories with parent filtering)
  @Get('subcategories')
  async getSubcategories(
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '100',
    @Query('search') search?: string,
    @Query('lang') lang: string = 'te',
    @Query('parentId') parentId?: string,
    @Query('status') status?: string
  ) {
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const take = Math.min(200, Math.max(1, parseInt(limit, 10) || 100));
    const skip = (pageNum - 1) * take;

    let targetParentCondition: any = { not: null };

    if (parentId && parentId !== 'all') {
      try {
        let parentMatches: any[] = [];
        const cleanPid = String(parentId).toLowerCase().trim();
        const parsed = parseInt(cleanPid, 10);

        // First look up by numeric ID or slug if provided
        let initialMatch: any = null;
        if (!isNaN(parsed) && parsed > 0) {
          initialMatch = await this.prisma.contentCategory.findUnique({ where: { id: parsed } });
        } else {
          initialMatch = await this.prisma.contentCategory.findFirst({
            where: { OR: [{ slug: parentId }, { slug: cleanPid }] }
          });
        }

        const matchedSlug = String(initialMatch?.slug || cleanPid).toLowerCase();

        if (
          ['pooja', 'pooja-vidhanam', 'poojalu-vrathaalu', '113'].includes(cleanPid) ||
          ['pooja', 'pooja-vidhanam', 'poojalu-vrathaalu'].includes(matchedSlug)
        ) {
          parentMatches = await this.prisma.contentCategory.findMany({
            where: { OR: [{ id: 113 }, { slug: 'pooja-vidhanam' }, { slug: 'pooja' }], parentId: null }
          });
        } else if (
          ['stotras', 'divine-stotras', '114', '4'].includes(cleanPid) ||
          ['stotras', 'divine-stotras'].includes(matchedSlug)
        ) {
          parentMatches = await this.prisma.contentCategory.findMany({
            where: { OR: [{ id: 114 }, { slug: 'stotras' }, { slug: 'divine-stotras' }, { id: 4 }], parentId: null }
          });
        } else if (
          ['slokas', 'daily-slokas', '115'].includes(cleanPid) ||
          ['slokas', 'daily-slokas'].includes(matchedSlug)
        ) {
          parentMatches = await this.prisma.contentCategory.findMany({
            where: { OR: [{ id: 115 }, { slug: 'slokas' }, { slug: 'daily-slokas' }], parentId: null }
          });
        } else if (
          ['songs', 'bhajans', 'bhajans-songs', '116'].includes(cleanPid) ||
          ['songs', 'bhajans', 'bhajans-songs'].includes(matchedSlug)
        ) {
          parentMatches = await this.prisma.contentCategory.findMany({
            where: { OR: [{ id: 116 }, { slug: 'songs' }, { slug: 'bhajans' }, { slug: 'bhajans-songs' }], parentId: null }
          });
        } else if (initialMatch) {
          parentMatches = [initialMatch];
        }

        if (parentMatches.length > 0) {
          const rootIds = parentMatches.map((p) => p.id);
          const childCats = await this.prisma.contentCategory.findMany({
            where: { parentId: { in: rootIds }, isArchived: false },
            select: { id: true }
          });
          const allFamilyIds = Array.from(new Set([...rootIds, ...childCats.map((c) => c.id)]));
          targetParentCondition = { in: allFamilyIds };
        } else {
          targetParentCondition = -999999;
        }
      } catch (_) {
        targetParentCondition = -999999;
      }
    }

    const where: any = {
      parentId: targetParentCondition,
      isArchived: false
    };

    if (search && search.trim() !== '') {
      where.AND = [
        {
          OR: [
            { slug: { contains: search.trim() } },
            { translations: { some: { title: { contains: search.trim() } } } }
          ]
        }
      ];
    }

    let totalRecords = 0;
    let items: any[] = [];
    try {
      [totalRecords, items] = await Promise.all([
        this.prisma.contentCategory.count({ where }),
        this.prisma.contentCategory.findMany({
          where,
          skip,
          take,
          orderBy: { displayOrder: 'asc' },
          include: {
            parent: { include: { translations: true } },
            translations: { include: { language: true } },
            _count: { select: { devotionalContents: true, subcategories: true } }
          }
        })
      ]);
    } catch (err) {
      console.warn('[Admin] Subcategories DB query warning:', err);
    }

    if (items.length > 0) {
      let customImages: Record<string, string> = {};
      let customDeities: Record<string, string> = {};
      let customStatuses: Record<string, string> = {};
      try {
        const [imgSetting, deitySetting, statusSetting] = await Promise.all([
          this.prisma.appSetting.findUnique({ where: { key: 'subcategory_images' } }),
          this.prisma.appSetting.findUnique({ where: { key: 'subcategory_deities' } }),
          this.prisma.appSetting.findUnique({ where: { key: 'subcategory_statuses' } })
        ]);
        if (imgSetting && imgSetting.value) customImages = JSON.parse(imgSetting.value);
        if (deitySetting && deitySetting.value) customDeities = JSON.parse(deitySetting.value);
        if (statusSetting && statusSetting.value) customStatuses = JSON.parse(statusSetting.value);
      } catch (_) { }

      const totalPages = Math.ceil(totalRecords / take);
      let formatted = items.map(cat => {
        const preferred = cat.translations.find((t: any) => t.language?.code === lang) || cat.translations[0];
        const parentPref = cat.parent?.translations?.find((t: any) => t.languageId === preferred?.languageId) || cat.parent?.translations?.[0];
        const pSlug = cat.parent?.slug || 'pooja';
        const customImg = customImages[String(cat.id)] || customImages[cat.slug];
        const deityId = customDeities[String(cat.id)] || customDeities[cat.slug] || 'ayyappa';
        const subStatus = customStatuses[String(cat.id)] || customStatuses[cat.slug] || 'active';

        // Format clean title if not in DB translations
        const titleFormatted = cat.slug
          .replace(/-/g, ' ')
          .replace(/\b\w/g, (l: string) => l.toUpperCase());

        const finalTitle = (preferred?.title && preferred.title !== cat.slug)
          ? preferred.title
          : titleFormatted;

        const devCount = cat._count?.devotionalContents ?? 0;
        const childTypesCount = cat._count?.subcategories ?? 0;
        const combinedTypesCount = devCount > 0 && childTypesCount > 0
          ? (devCount + childTypesCount)
          : (devCount || childTypesCount || 0);

        return {
          id: String(cat.id),
          slug: cat.slug,
          title: finalTitle,
          description: preferred?.description || '',
          parentId: cat.parentId,
          parentSlug: pSlug,
          parentTitle: parentPref ? parentPref.title : pSlug,
          displayOrder: cat.displayOrder,
          isAudio: cat.isAudio,
          typesCount: combinedTypesCount,
          deityId,
          status: subStatus,
          isActive: subStatus === 'active',
          imageUrl: customImg || resolveCategoryCardArtwork(cat.slug, finalTitle, pSlug, cat.displayOrder),
          image: customImg || resolveCategoryCardArtwork(cat.slug, finalTitle, pSlug, cat.displayOrder),
          createdAt: cat.createdAt
        };
      });

      if (status && status !== 'all') {
        formatted = formatted.filter(s => s.status === status);
      }

      return {
        data: formatted,
        meta: {
          page: pageNum,
          limit: take,
          totalRecords: (status && status !== 'all') ? formatted.length : totalRecords,
          totalPages: (status && status !== 'all') ? Math.ceil(formatted.length / take) : totalPages,
          hasNextPage: pageNum < totalPages,
          hasPreviousPage: pageNum > 1
        }
      };
    }

    // Purely database-driven: return empty list if no subcategories exist in DB
    return {
      data: [],
      meta: {
        page: pageNum,
        limit: take,
        totalRecords: 0,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false
      }
    };
  }

  // 5b. Single Subcategory Detail from DB (with multi-language translations & attached verses)
  @Get('subcategories/:id')
  async getSubcategoryDetail(
    @Param('id') id: string,
    @Query('lang') lang: string = 'te'
  ) {
    const isNum = !isNaN(Number(id));
    const where: any = isNum ? { id: Number(id) } : { slug: id };

    let customImages: Record<string, string> = {};
    let customDeities: Record<string, string> = {};
    let customStatuses: Record<string, string> = {};
    let typeStatuses: Record<string, string> = {};
    try {
      const [imgSetting, deitySetting, statusSetting, typeStatusSetting] = await Promise.all([
        this.prisma.appSetting.findUnique({ where: { key: 'subcategory_images' } }),
        this.prisma.appSetting.findUnique({ where: { key: 'subcategory_deities' } }),
        this.prisma.appSetting.findUnique({ where: { key: 'subcategory_statuses' } }),
        this.prisma.appSetting.findUnique({ where: { key: 'type_statuses' } })
      ]);
      if (imgSetting && imgSetting.value) customImages = JSON.parse(imgSetting.value);
      if (deitySetting && deitySetting.value) customDeities = JSON.parse(deitySetting.value);
      if (statusSetting && statusSetting.value) customStatuses = JSON.parse(statusSetting.value);
      if (typeStatusSetting && typeStatusSetting.value) typeStatuses = JSON.parse(typeStatusSetting.value);
    } catch (_) { }

    try {
      const cat = await this.prisma.contentCategory.findFirst({
        where,
        include: {
          parent: {
            include: {
              translations: {
                include: { language: true }
              }
            }
          },
          translations: {
            include: { language: true }
          },
          devotionalContents: {
            orderBy: { displayOrder: 'asc' }
          },
          subcategories: {
            where: { isArchived: false },
            orderBy: { displayOrder: 'asc' },
            include: {
              translations: {
                include: { language: true }
              }
            }
          }
        }
      });

      if (cat) {
        const exactMatch = cat.translations.find((t: any) => t.language?.code === lang);
        const preferred = exactMatch || cat.translations[0];
        const exactParentMatch = cat.parent?.translations?.find((t: any) => t.language?.code === lang);
        const parentPref = exactParentMatch || cat.parent?.translations?.[0];
        const pSlug = cat.parent?.slug || 'pooja';
        const customImg = customImages[String(cat.id)] || customImages[cat.slug];

        const allTranslations = cat.translations.map((t: any) => ({
          code: t.language?.code || 'en',
          name: t.language?.name || 'English',
          title: t.title,
          description: t.description || null
        }));

        // Fetch any localized devotional content translations for this language
        const contentKeys = cat.devotionalContents.map((d: any) => `devotional_content_${d.id}_${lang.toLowerCase()}`);
        let contentSettingMap = new Map<string, any>();
        if (contentKeys.length > 0) {
          try {
            const contentSettings = await this.prisma.appSetting.findMany({
              where: { key: { in: contentKeys } }
            });
            for (const s of contentSettings) {
              try { contentSettingMap.set(s.key, JSON.parse(s.value)); } catch { }
            }
          } catch { }
        }

        const contents = cat.devotionalContents.map((d: any) => {
          const loc = contentSettingMap.get(`devotional_content_${d.id}_${lang.toLowerCase()}`);
          const cStatus = typeStatuses[String(d.id)] || (d.isPublished !== false ? 'active' : 'inactive');
          return {
            id: d.id,
            title: loc?.title || d.title,
            slug: d.slug,
            sacredText: loc?.sacredText || d.sacredText || null,
            meaning: loc?.meaning || d.meaning || null,
            displayOrder: d.displayOrder,
            status: cStatus,
            isPublished: cStatus === 'active',
            hasExactTranslation: Boolean(loc)
          };
        });

        const subcategories = cat.subcategories.map((sub: any) => {
          const subPref = sub.translations.find((t: any) => t.language?.code === lang) || sub.translations[0];
          return {
            id: String(sub.id),
            title: subPref ? subPref.title : sub.slug,
            slug: sub.slug,
            description: subPref ? subPref.description : null
          };
        });

        const catStatus = customStatuses[String(cat.id)] || customStatuses[cat.slug] || 'active';

        return {
          success: true,
          data: {
            id: String(cat.id),
            slug: cat.slug,
            title: exactMatch ? exactMatch.title : (preferred ? preferred.title : cat.slug),
            description: exactMatch ? exactMatch.description : (preferred ? preferred.description : null),
            exactTitle: exactMatch ? exactMatch.title : null,
            exactDescription: exactMatch ? exactMatch.description : null,
            hasExactTranslation: Boolean(exactMatch),
            requestedLang: lang,
            parentId: cat.parentId,
            parentTitle: exactParentMatch ? exactParentMatch.title : (parentPref ? parentPref.title : pSlug),
            parentSlug: pSlug,
            displayOrder: cat.displayOrder,
            isAudio: cat.isAudio,
            typesCount: (contents.length || 0) + (subcategories.length || 0),
            isSubcategory: Boolean(cat.parentId),
            status: catStatus,
            isActive: catStatus === 'active',
            deityId: customDeities[String(cat.id)] || customDeities[cat.slug] || 'ayyappa',
            imageUrl: customImg || resolveCategoryCardArtwork(cat.slug, preferred ? preferred.title : cat.slug, pSlug, cat.displayOrder),
            image: customImg || resolveCategoryCardArtwork(cat.slug, preferred ? preferred.title : cat.slug, pSlug, cat.displayOrder),
            translations: allTranslations,
            contents,
            subcategories,
            createdAt: cat.createdAt,
            updatedAt: cat.updatedAt
          }
        };
      }
    } catch (err) {
      console.warn('[Admin] getSubcategoryDetail DB query error:', err);
    }

    throw new NotFoundException(`Subcategory #${id} not found in database.`);
  }

  // 6. Devotional Content (Stotras, Mantras, Slokas, Poojas)
  @Get('content')
  async getDevotionalContent(
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
    @Query('search') search?: string,
    @Query('categoryId') categoryId?: string,
    @Query('status') status?: string
  ) {
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const take = Math.min(5000, Math.max(1, parseInt(limit, 10) || 20));
    const skip = (pageNum - 1) * take;

    const where: any = {};
    if (categoryId) where.categoryId = Number(categoryId);
    if (search && search.trim() !== '') {
      where.OR = [
        { title: { contains: search.trim() } },
        { slug: { contains: search.trim() } }
      ];
    }

    try {
      const [totalRecords, items, typeStatusSetting] = await Promise.all([
        this.prisma.devotionalContent.count({ where }),
        this.prisma.devotionalContent.findMany({
          where,
          skip,
          take,
          orderBy: { displayOrder: 'asc' },
          include: { category: true }
        }),
        this.prisma.appSetting.findUnique({ where: { key: 'type_statuses' } })
      ]);

      let typeStatuses: Record<string, string> = {};
      if (typeStatusSetting && typeStatusSetting.value) {
        try { typeStatuses = JSON.parse(typeStatusSetting.value); } catch { }
      }

      let formatted = items.map((i: any) => {
        const itemStatus = typeStatuses[String(i.id)] || (i.isPublished !== false ? 'active' : 'inactive');
        return {
          ...i,
          status: itemStatus,
          isPublished: itemStatus === 'active'
        };
      });

      if (status && status !== 'all') {
        formatted = formatted.filter((i: any) => i.status === status);
      }

      return {
        data: formatted,
        meta: {
          page: pageNum,
          limit: take,
          totalRecords: (status && status !== 'all') ? formatted.length : totalRecords,
          totalPages: (status && status !== 'all') ? Math.ceil(formatted.length / take) : Math.ceil(totalRecords / take),
          hasNextPage: pageNum < Math.ceil(totalRecords / take),
          hasPreviousPage: pageNum > 1
        }
      };
    } catch (err: any) {
      console.warn('getDevotionalContent error handled safely:', err?.message);
      return {
        data: [],
        meta: {
          page: pageNum,
          limit: take,
          totalRecords: 0,
          totalPages: 0,
          hasNextPage: false,
          hasPreviousPage: false
        }
      };
    }
  }

  // 6b. Single Devotional Content / Subcategory Type Detail from DB
  @Get('content/:id')
  async getDevotionalContentDetail(
    @Param('id') id: string,
    @Query('lang') lang: string = 'te'
  ) {
    const numId = parseInt(id, 10);
    if (isNaN(numId)) {
      throw new BadRequestException('Invalid content ID');
    }

    const item = await this.prisma.devotionalContent.findUnique({
      where: { id: numId },
      include: {
        category: {
          include: {
            parent: {
              include: {
                translations: { include: { language: true } }
              }
            },
            translations: { include: { language: true } }
          }
        }
      }
    });

    if (!item) {
      throw new NotFoundException(`Devotional content #${id} not found.`);
    }

    let typeStatuses: Record<string, string> = {};
    try {
      const typeStatusSetting = await this.prisma.appSetting.findUnique({ where: { key: 'type_statuses' } });
      if (typeStatusSetting && typeStatusSetting.value) typeStatuses = JSON.parse(typeStatusSetting.value);
    } catch { }

    // Check localized translations from appSetting for requested lang
    let locSetting: any = null;
    try {
      const s = await this.prisma.appSetting.findUnique({
        where: { key: `devotional_content_${item.id}_${lang.toLowerCase()}` }
      });
      if (s && s.value) locSetting = JSON.parse(s.value);
    } catch { }

    // Find all translations for this content in appSetting
    const allSettings = await this.prisma.appSetting.findMany({
      where: { key: { startsWith: `devotional_content_${item.id}_` } }
    });
    const contentTranslations: any[] = [];
    for (const s of allSettings) {
      const code = s.key.replace(`devotional_content_${item.id}_`, '');
      try {
        const val = JSON.parse(s.value);
        contentTranslations.push({
          code,
          title: val.title,
          sacredText: val.sacredText,
          meaning: val.meaning
        });
      } catch { }
    }

    const itemStatus = typeStatuses[String(item.id)] || (item.isPublished !== false ? 'active' : 'inactive');

    return {
      success: true,
      data: {
        id: item.id,
        categoryId: item.categoryId,
        title: locSetting?.title || item.title,
        slug: item.slug,
        sacredText: locSetting?.sacredText || item.sacredText || '',
        meaning: locSetting?.meaning || item.meaning || '',
        featuredImage: item.featuredImage || null,
        image: item.featuredImage || null,
        imageUrl: item.featuredImage || null,
        exactTitle: locSetting ? locSetting.title : null,
        exactSacredText: locSetting ? locSetting.sacredText : null,
        exactMeaning: locSetting ? locSetting.meaning : null,
        hasExactTranslation: Boolean(locSetting),
        requestedLang: lang,
        translations: contentTranslations,
        displayOrder: item.displayOrder,
        status: itemStatus,
        isPublished: itemStatus === 'active',
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        category: item.category ? {
          id: item.category.id,
          slug: item.category.slug,
          parentId: item.category.parentId,
          parentSlug: item.category.parent?.slug,
          parentTitle: item.category.parent?.translations?.find((t: any) => t.language?.code === lang)?.title
            || item.category.parent?.translations?.[0]?.title || item.category.parent?.slug,
          translations: (item.category.translations || []).map((t: any) => ({
            code: t.language?.code,
            name: t.language?.name,
            title: t.title,
            description: t.description
          }))
        } : null
      }
    };
  }

  @Post('content')
  async createDevotionalContent(@Body() body: { categoryId: number; title: string; slug: string; sacredText?: string; meaning?: string; displayOrder?: number; isPublished?: boolean; status?: string; lang?: string; image?: string; featuredImage?: string }) {
    const statusVal = body.status || (body.isPublished !== false ? 'active' : 'inactive');
    let finalImg = (body.featuredImage || body.image || '').trim();
    if (finalImg.startsWith('data:image/')) {
      finalImg = this.saveBase64Image(finalImg, 'content');
    }

    const created = await this.prisma.devotionalContent.create({
      data: {
        categoryId: Number(body.categoryId),
        title: body.title,
        slug: body.slug || `content-${Date.now()}`,
        sacredText: body.sacredText || '',
        meaning: body.meaning || '',
        featuredImage: finalImg || null,
        displayOrder: body.displayOrder !== undefined ? Number(body.displayOrder) : 0,
        isPublished: statusVal === 'active'
      }
    });

    if (body.status !== undefined) {
      try {
        const typeStatusSetting = await this.prisma.appSetting.findUnique({ where: { key: 'type_statuses' } });
        let map: Record<string, string> = {};
        if (typeStatusSetting && typeStatusSetting.value) {
          try { map = JSON.parse(typeStatusSetting.value); } catch { }
        }
        map[String(created.id)] = body.status;
        await this.prisma.appSetting.upsert({
          where: { key: 'type_statuses' },
          update: { value: JSON.stringify(map) },
          create: { key: 'type_statuses', value: JSON.stringify(map), description: 'Subcategory Type Statuses Map' }
        });
      } catch (_) { }
    }

    if (body.lang) {
      const contentKey = `devotional_content_${created.id}_${String(body.lang).toLowerCase()}`;
      await this.prisma.appSetting.upsert({
        where: { key: contentKey },
        update: {
          value: JSON.stringify({
            title: body.title,
            sacredText: body.sacredText,
            meaning: body.meaning
          }),
          description: `Localized devotional content ${created.id} in ${body.lang.toUpperCase()}`
        },
        create: {
          key: contentKey,
          value: JSON.stringify({
            title: body.title,
            sacredText: body.sacredText,
            meaning: body.meaning
          }),
          description: `Localized devotional content ${created.id} in ${body.lang.toUpperCase()}`
        }
      });
    }

    return { success: true, data: { ...created, status: statusVal, image: created.featuredImage, imageUrl: created.featuredImage } };
  }

  @Put('content/:id')
  async updateDevotionalContent(@Param('id') id: string, @Body() body: any) {
    const numId = parseInt(id, 10);
    const statusVal = body.status !== undefined ? body.status : (body.isPublished !== undefined ? (body.isPublished ? 'active' : 'inactive') : undefined);
    const isPubVal = statusVal !== undefined ? (statusVal === 'active') : (body.isPublished !== undefined ? Boolean(body.isPublished) : undefined);

    let finalImg: string | undefined = undefined;
    if (body.featuredImage !== undefined || body.image !== undefined) {
      const rawImg = (body.featuredImage || body.image || '').trim();
      if (rawImg.startsWith('data:image/')) {
        finalImg = this.saveBase64Image(rawImg, 'content');
      } else {
        finalImg = rawImg || null;
      }
    }

    const updated = await this.prisma.devotionalContent.update({
      where: { id: numId },
      data: {
        title: body.title,
        slug: body.slug,
        sacredText: body.sacredText,
        meaning: body.meaning,
        ...(finalImg !== undefined ? { featuredImage: finalImg } : {}),
        displayOrder: body.displayOrder !== undefined ? Number(body.displayOrder) : undefined,
        isPublished: isPubVal
      }
    });

    if (body.status !== undefined) {
      try {
        const typeStatusSetting = await this.prisma.appSetting.findUnique({ where: { key: 'type_statuses' } });
        let map: Record<string, string> = {};
        if (typeStatusSetting && typeStatusSetting.value) {
          try { map = JSON.parse(typeStatusSetting.value); } catch { }
        }
        map[String(numId)] = body.status;
        await this.prisma.appSetting.upsert({
          where: { key: 'type_statuses' },
          update: { value: JSON.stringify(map) },
          create: { key: 'type_statuses', value: JSON.stringify(map), description: 'Subcategory Type Statuses Map' }
        });
      } catch (_) { }
    }

    if (body.lang) {
      const contentKey = `devotional_content_${numId}_${String(body.lang).toLowerCase()}`;
      await this.prisma.appSetting.upsert({
        where: { key: contentKey },
        update: {
          value: JSON.stringify({
            title: body.title,
            sacredText: body.sacredText,
            meaning: body.meaning
          }),
          description: `Localized devotional content ${numId} in ${body.lang.toUpperCase()}`
        },
        create: {
          key: contentKey,
          value: JSON.stringify({
            title: body.title,
            sacredText: body.sacredText,
            meaning: body.meaning
          }),
          description: `Localized devotional content ${numId} in ${body.lang.toUpperCase()}`
        }
      });
    }

    return { success: true, data: { ...updated, status: statusVal, image: updated.featuredImage, imageUrl: updated.featuredImage } };
  }

  @Post('content/:id/image')
  async uploadContentImage(@Param('id') id: string, @Body() body: { image: string }) {
    if (!body || !body.image) throw new BadRequestException('Image payload required');
    const numId = parseInt(id, 10);
    let finalUrl = body.image.trim();
    if (finalUrl.startsWith('data:image/')) {
      finalUrl = this.saveBase64Image(finalUrl, 'content');
    }
    await this.prisma.devotionalContent.update({
      where: { id: numId },
      data: { featuredImage: finalUrl }
    });
    return { success: true, imageUrl: finalUrl, featuredImage: finalUrl, image: finalUrl };
  }

  @Delete('content/:id')
  async deleteDevotionalContent(@Param('id') id: string) {
    await this.prisma.devotionalContent.delete({ where: { id: parseInt(id, 10) } });
    return { success: true };
  }

  @Post('content/batch-delete')
  async batchDeleteDevotionalContent(@Body() body: { ids: (number | string)[] }) {
    if (!body || !body.ids || !Array.isArray(body.ids) || body.ids.length === 0) {
      throw new BadRequestException('No content IDs provided for batch deletion');
    }
    const numIds = body.ids.map(id => Number(id)).filter(id => !isNaN(id));
    const result = await this.prisma.devotionalContent.deleteMany({
      where: { id: { in: numIds } }
    });
    return {
      success: true,
      count: result.count,
      message: `${result.count} subcategory type record(s) deleted from database.`
    };
  }


  // 7. Audio & Media Asset Management
  @Get('media/audio')
  async getAudioList(
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
    @Query('search') search?: string
  ) {
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const take = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const skip = (pageNum - 1) * take;

    const where: any = { isAudio: true, isArchived: false };
    if (search) {
      where.translations = { some: { title: { contains: search.trim() } } };
    }

    const [totalRecords, items] = await Promise.all([
      this.prisma.contentCategory.count({ where }),
      this.prisma.contentCategory.findMany({
        where,
        skip,
        take,
        include: { translations: true }
      })
    ]);

    const data = items.map(c => ({
      id: c.id,
      title: c.translations[0]?.title || c.slug,
      slug: c.slug,
      duration: '00:40',
      status: 'AVAILABLE_OFFLINE',
      url: `/audio/${c.slug}.mp3`
    }));

    return {
      data,
      meta: {
        page: pageNum,
        limit: take,
        totalRecords,
        totalPages: Math.ceil(totalRecords / take),
        hasNextPage: pageNum < Math.ceil(totalRecords / take),
        hasPreviousPage: pageNum > 1
      }
    };
  }

  // 8. Panchangam & Festivals CRUD (View All, View by ID, Create, Update, Delete - Yearly Based)
  @Get('panchangam/festivals')
  async getFestivals(
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '100',
    @Query('search') search?: string,
    @Query('year') year?: string
  ) {
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const take = Math.min(200, Math.max(1, parseInt(limit, 10) || 100));
    const skip = (pageNum - 1) * take;

    const where: any = {};
    if (search && search.trim() !== '') {
      const q = search.trim();
      where.OR = [
        { slug: { contains: q } },
        { sourceNote: { contains: q } },
        { translations: { some: { name: { contains: q } } } },
        { translations: { some: { description: { contains: q } } } }
      ];
    }

    if (year && year !== 'all' && !isNaN(parseInt(year, 10))) {
      const y = parseInt(year, 10);
      where.festivalDate = {
        gte: new Date(`${y}-01-01T00:00:00.000Z`),
        lte: new Date(`${y}-12-31T23:59:59.999Z`)
      };
    }

    try {
      const [totalRecords, items] = await Promise.all([
        this.prisma.festival.count({ where }),
        this.prisma.festival.findMany({
          where,
          skip,
          take,
          orderBy: { festivalDate: 'asc' },
          include: { translations: { include: { language: true } } }
        })
      ]);

      return {
        success: true,
        data: items,
        meta: {
          page: pageNum,
          limit: take,
          totalRecords,
          totalPages: Math.ceil(totalRecords / take),
          hasNextPage: pageNum < Math.ceil(totalRecords / take),
          hasPreviousPage: pageNum > 1
        }
      };
    } catch (err) {
      console.warn('[Admin] Festival database query error:', err);
      return {
        success: true,
        data: [],
        meta: {
          page: pageNum,
          limit: take,
          totalRecords: 0,
          totalPages: 0,
          hasNextPage: false,
          hasPreviousPage: false
        }
      };
    }
  }

  @Get('panchangam/festivals/:id')
  async getFestivalById(@Param('id') id: string) {
    const numId = parseInt(id, 10);
    if (!isNaN(numId)) {
      try {
        const item = await this.prisma.festival.findUnique({
          where: { id: numId },
          include: { translations: { include: { language: true } } }
        });
        if (item) {
          return { success: true, data: item };
        }
      } catch (err) {
        console.warn('Get festival by id error:', err);
      }
    }

    return { success: false, statusCode: 404, message: `Festival '${id}' not found.` };
  }

  @Post('panchangam/festivals')
  async createFestival(@Body() body: { name: string; slug?: string; date?: string; festivalDate?: string; sourceNote?: string; lang?: string; isPublished?: boolean }) {
    if (!body.name || !body.name.trim()) {
      return { success: false, statusCode: 400, message: 'Festival name is required.' };
    }

    const defaultLang = await this.prisma.language.findFirst({ where: { code: body.lang || 'en' } })
      || await this.prisma.language.findFirst({ where: { code: 'te' } })
      || await this.prisma.language.findFirst();

    const festivalDateStr = body.date || body.festivalDate || new Date().toISOString().split('T')[0];
    const generatedSlug = body.slug || (body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || `fest-${Date.now()}`);

    try {
      const created = await this.prisma.festival.create({
        data: {
          slug: generatedSlug,
          festivalDate: new Date(festivalDateStr),
          sourceNote: body.sourceNote || 'Sabarimala Devaswom Calendar',
          isPublished: body.isPublished !== undefined ? Boolean(body.isPublished) : true,
          translations: {
            create: {
              languageId: defaultLang ? defaultLang.id : 1,
              name: body.name.trim(),
              description: body.sourceNote || ''
            }
          }
        },
        include: { translations: { include: { language: true } } }
      });
      return { success: true, data: created };
    } catch (err: any) {
      return { success: false, statusCode: 500, message: err.message || 'Error creating festival.' };
    }
  }

  @Put('panchangam/festivals/:id')
  async updateFestival(@Param('id') id: string, @Body() body: any) {
    const numId = parseInt(id, 10);
    if (isNaN(numId)) {
      return { success: false, statusCode: 400, message: 'Invalid festival ID.' };
    }

    try {
      const dateVal = body.date || body.festivalDate;
      const updated = await this.prisma.festival.update({
        where: { id: numId },
        data: {
          slug: body.slug ? body.slug.trim() : undefined,
          festivalDate: dateVal ? new Date(dateVal) : undefined,
          sourceNote: body.sourceNote !== undefined ? body.sourceNote : undefined,
          isPublished: body.isPublished !== undefined ? Boolean(body.isPublished) : undefined,
        }
      });

      if (body.name && body.name.trim()) {
        const targetLangCode = body.lang || 'en';
        const lang = await this.prisma.language.findFirst({ where: { code: targetLangCode } })
          || await this.prisma.language.findFirst({ where: { code: 'te' } })
          || await this.prisma.language.findFirst();

        if (lang) {
          await this.prisma.festivalTranslation.upsert({
            where: {
              festivalId_languageId: {
                festivalId: numId,
                languageId: lang.id,
              }
            },
            update: {
              name: body.name.trim(),
              description: body.sourceNote || body.description || '',
            },
            create: {
              festivalId: numId,
              languageId: lang.id,
              name: body.name.trim(),
              description: body.sourceNote || body.description || '',
            }
          });
        }
      }

      const fullItem = await this.prisma.festival.findUnique({
        where: { id: numId },
        include: { translations: { include: { language: true } } }
      });

      return { success: true, data: fullItem || updated };
    } catch (err: any) {
      return { success: false, statusCode: 500, message: err.message || 'Error updating festival.' };
    }
  }

  @Delete('panchangam/festivals/:id')
  async deleteFestival(@Param('id') id: string) {
    const numId = parseInt(id, 10);
    if (!isNaN(numId)) {
      try {
        await this.prisma.festival.delete({ where: { id: numId } });
        return { success: true };
      } catch (err: any) {
        return { success: false, statusCode: 500, message: err.message || 'Error deleting festival.' };
      }
    }
    return { success: true };
  }

  // 8.1 Panchangam Daily Entries CRUD (View All, View by ID, Create/Override, Update, Delete)
  @Get('panchangam/entries')
  async getPanchangamEntries(
    @Query('city') cityQuery?: string,
    @Query('year') yearQuery?: string,
    @Query('month') monthQuery?: string,
    @Query('lang') langQuery?: string,
  ) {
    const city = cityQuery || 'Hyderabad';
    const lang = langQuery || 'te';
    const now = new Date();
    const year = parseInt(yearQuery || '', 10) || now.getFullYear();
    const month = parseInt(monthQuery || '', 10) || (now.getMonth() + 1); // 1-12

    // Calculate days in the given month
    const totalDays = new Date(year, month, 0).getDate();
    const startDate = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
    const endDate = new Date(Date.UTC(year, month - 1, totalDays, 23, 59, 59, 999));

    // Fetch any manual DB overrides from panchangam_entries
    let dbOverrides: any[] = [];
    try {
      dbOverrides = await this.prisma.panchangamEntry.findMany({
        where: {
          calendarDate: {
            gte: startDate,
            lte: endDate,
          },
        },
        include: {
          translations: {
            include: { language: true }
          }
        }
      });
    } catch (err) {
      console.warn('[Admin] panchangamEntry table read warning:', err);
    }

    // Map overrides by ISO date string (YYYY-MM-DD)
    const overrideMap = new Map<string, any>();
    for (const ov of dbOverrides) {
      const iso = new Date(ov.calendarDate).toISOString().slice(0, 10);
      overrideMap.set(iso, ov);
    }

    const days: any[] = [];
    for (let d = 1; d <= totalDays; d++) {
      const dayDate = new Date(Date.UTC(year, month - 1, d, 6, 0, 0));
      const iso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

      // Calculate astronomical base values
      let astro: any = {};
      try {
        astro = PanchangamCalculator.calculateDay(dayDate, city, lang);
      } catch (calcErr) {
        astro = {
          isoDate: iso,
          dayNumber: d,
          year,
          city,
          vaaram: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dayDate.getUTCDay()],
          paksham: 'Shukla Paksha',
          tithi: 'Prathama',
          nakshatram: 'Ashwini',
          samvatsaram: 'Sri Krodhi Naama Samvatsara',
          sunrise: '06:15 AM',
          sunset: '06:05 PM',
          rahuKalam: '04:30 PM - 06:00 PM',
        };
      }

      if (overrideMap.has(iso)) {
        const ov = overrideMap.get(iso);
        const trans = ov.translations?.find((t: any) => t.language?.code === lang)
          || ov.translations?.[0] || {};
        let details: any = {};
        try {
          if (trans.detailsJson) details = JSON.parse(trans.detailsJson);
        } catch (_) { }

        days.push({
          id: ov.id,
          date: iso,
          calendarDate: ov.calendarDate,
          dayNumber: d,
          city: ov.locationName || city,
          isOverride: true,
          vaaram: trans.vaaram || astro.vaaram,
          samvatsaram: trans.samvatsaram || astro.samvatsaram,
          paksham: trans.paksham || astro.paksham,
          tithi: trans.tithi || astro.tithi,
          tithiEndTime: details.tithiEndTime || astro.tithiEndTime,
          nakshatram: trans.nakshatram || astro.nakshatram,
          nakshatraEndTime: details.nakshatraEndTime || astro.nakshatraEndTime,
          sunrise: details.sunrise || astro.sunrise,
          sunset: details.sunset || astro.sunset,
          rahuKalam: details.rahuKalam || astro.rahuKalam,
          yamagandam: details.yamagandam || astro.yamagandam,
          gulikaKalam: details.gulikaKalam || astro.gulikaKalam,
          abhijit: details.abhijit || '11:45 AM - 12:35 PM',
          varjyam: details.varjyam || 'None',
          ayanaRitu: trans.ayanaRitu || 'Dakshinayanam / Hemanta Ritu',
          translations: ov.translations || []
        });
      } else {
        days.push({
          id: null,
          date: iso,
          calendarDate: dayDate,
          dayNumber: d,
          city,
          isOverride: false,
          vaaram: astro.vaaram,
          samvatsaram: astro.samvatsaram,
          paksham: astro.paksham,
          tithi: astro.tithi,
          tithiEndTime: astro.tithiEndTime,
          nakshatram: astro.nakshatram,
          nakshatraEndTime: astro.nakshatraEndTime,
          sunrise: astro.sunrise,
          sunset: astro.sunset,
          rahuKalam: astro.rahuKalam,
          yamagandam: astro.yamagandam,
          gulikaKalam: astro.gulikaKalam,
          abhijit: '11:45 AM - 12:35 PM',
          varjyam: 'None',
          ayanaRitu: 'Uttarayanam / Shishira Ritu',
          translations: []
        });
      }
    }

    return {
      success: true,
      data: days,
      meta: {
        city,
        year,
        month,
        totalDays,
        overridesCount: dbOverrides.length
      }
    };
  }

  @Get('panchangam/entries/:id')
  async getPanchangamEntryById(@Param('id') id: string, @Query('lang') langQuery?: string) {
    const lang = langQuery || 'te';
    const numId = parseInt(id, 10);
    let entry: any = null;

    if (!isNaN(numId)) {
      entry = await this.prisma.panchangamEntry.findUnique({
        where: { id: numId },
        include: { translations: { include: { language: true } } }
      });
    } else if (id && id.match(/^\d{4}-\d{2}-\d{2}$/)) {
      const dt = new Date(`${id}T00:00:00.000Z`);
      entry = await this.prisma.panchangamEntry.findFirst({
        where: { calendarDate: dt },
        include: { translations: { include: { language: true } } }
      });
      if (!entry) {
        const astro = PanchangamCalculator.calculateDay(dt, 'Hyderabad', lang);
        return {
          success: true,
          data: {
            id: null,
            date: id,
            calendarDate: dt,
            isOverride: false,
            ...astro
          }
        };
      }
    }

    if (!entry) {
      throw new NotFoundException('Panchangam entry not found');
    }

    return { success: true, data: entry };
  }

  @Post('panchangam/entries')
  async upsertPanchangamEntry(@Body() body: any) {
    if (!body.date && !body.calendarDate) {
      throw new BadRequestException('A valid date (YYYY-MM-DD) is required.');
    }
    const isoDate = (body.date || body.calendarDate).slice(0, 10);
    const dateObj = new Date(`${isoDate}T00:00:00.000Z`);
    const locationName = body.locationName || body.city || 'Hyderabad';

    const langCode = body.lang || 'te';
    let language = await this.prisma.language.findFirst({ where: { code: langCode } });
    if (!language) {
      language = await this.prisma.language.findFirst();
    }
    const languageId = language ? language.id : 1;

    const detailsJson = JSON.stringify({
      sunrise: body.sunrise,
      sunset: body.sunset,
      rahuKalam: body.rahuKalam,
      yamagandam: body.yamagandam,
      gulikaKalam: body.gulikaKalam,
      tithiEndTime: body.tithiEndTime,
      nakshatraEndTime: body.nakshatraEndTime,
      abhijit: body.abhijit,
      varjyam: body.varjyam,
      notes: body.notes || ''
    });

    const entry = await this.prisma.panchangamEntry.upsert({
      where: { calendarDate: dateObj },
      update: {
        locationName,
        latitude: body.latitude ? parseFloat(body.latitude) : undefined,
        longitude: body.longitude ? parseFloat(body.longitude) : undefined,
      },
      create: {
        calendarDate: dateObj,
        locationName,
        latitude: body.latitude ? parseFloat(body.latitude) : undefined,
        longitude: body.longitude ? parseFloat(body.longitude) : undefined,
      }
    });

    const translation = await this.prisma.panchangamTranslation.upsert({
      where: {
        entryId_languageId: {
          entryId: entry.id,
          languageId: languageId
        }
      },
      update: {
        samvatsaram: body.samvatsaram || 'Sri Krodhi Naama Samvatsara',
        paksham: body.paksham || 'Shukla Paksha',
        tithi: body.tithi || 'Prathama',
        nakshatram: body.nakshatram || 'Ashwini',
        vaaram: body.vaaram || 'Aadivaaram',
        ayanaRitu: body.ayanaRitu || 'Uttarayanam',
        detailsJson,
      },
      create: {
        entryId: entry.id,
        languageId: languageId,
        samvatsaram: body.samvatsaram || 'Sri Krodhi Naama Samvatsara',
        paksham: body.paksham || 'Shukla Paksha',
        tithi: body.tithi || 'Prathama',
        nakshatram: body.nakshatram || 'Ashwini',
        vaaram: body.vaaram || 'Aadivaaram',
        ayanaRitu: body.ayanaRitu || 'Uttarayanam',
        detailsJson,
      }
    });

    return {
      success: true,
      data: {
        ...entry,
        translation
      }
    };
  }

  @Put('panchangam/entries/:id')
  async updatePanchangamEntry(@Param('id') id: string, @Body() body: any) {
    const numId = parseInt(id, 10);
    if (isNaN(numId)) {
      throw new BadRequestException('Invalid Panchangam ID');
    }

    const langCode = body.lang || 'te';
    let language = await this.prisma.language.findFirst({ where: { code: langCode } });
    if (!language) {
      language = await this.prisma.language.findFirst();
    }
    const languageId = language ? language.id : 1;

    const detailsJson = JSON.stringify({
      sunrise: body.sunrise,
      sunset: body.sunset,
      rahuKalam: body.rahuKalam,
      yamagandam: body.yamagandam,
      gulikaKalam: body.gulikaKalam,
      tithiEndTime: body.tithiEndTime,
      nakshatraEndTime: body.nakshatraEndTime,
      abhijit: body.abhijit,
      varjyam: body.varjyam,
      notes: body.notes || ''
    });

    const entry = await this.prisma.panchangamEntry.update({
      where: { id: numId },
      data: {
        locationName: body.locationName || body.city || undefined,
        calendarDate: body.date ? new Date(`${body.date.slice(0, 10)}T00:00:00.000Z`) : undefined,
      }
    });

    await this.prisma.panchangamTranslation.upsert({
      where: {
        entryId_languageId: {
          entryId: entry.id,
          languageId: languageId
        }
      },
      update: {
        samvatsaram: body.samvatsaram !== undefined ? body.samvatsaram : undefined,
        paksham: body.paksham !== undefined ? body.paksham : undefined,
        tithi: body.tithi !== undefined ? body.tithi : undefined,
        nakshatram: body.nakshatram !== undefined ? body.nakshatram : undefined,
        vaaram: body.vaaram !== undefined ? body.vaaram : undefined,
        ayanaRitu: body.ayanaRitu !== undefined ? body.ayanaRitu : undefined,
        detailsJson,
      },
      create: {
        entryId: entry.id,
        languageId: languageId,
        samvatsaram: body.samvatsaram || '',
        paksham: body.paksham || '',
        tithi: body.tithi || '',
        nakshatram: body.nakshatram || '',
        vaaram: body.vaaram || '',
        ayanaRitu: body.ayanaRitu || '',
        detailsJson,
      }
    });

    const full = await this.prisma.panchangamEntry.findUnique({
      where: { id: numId },
      include: { translations: { include: { language: true } } }
    });

    return { success: true, data: full };
  }

  @Delete('panchangam/entries/:id')
  async deletePanchangamEntry(@Param('id') id: string) {
    const numId = parseInt(id, 10);
    if (isNaN(numId)) {
      throw new BadRequestException('Invalid Panchangam ID');
    }

    try {
      await this.prisma.panchangamEntry.delete({
        where: { id: numId }
      });
      return { success: true, message: 'Panchangam override deleted, reverted to astronomical calculation.' };
    } catch (err: any) {
      return { success: false, statusCode: 500, message: err.message || 'Error deleting override.' };
    }
  }

  // 9. CMS Pages CRUD
  @Get('cms')
  async getCms() {
    return this.prisma.appSetting.findMany({
      where: {
        key: { in: ['about_us', 'privacy_policy', 'terms_conditions', 'refund_policy', 'sabarimala_guidelines', 'contact_us'] }
      }
    });
  }

  @Put('cms')
  async updateCms(@Body() body: { key: string; value: string; description?: string }) {
    const updated = await this.prisma.appSetting.upsert({
      where: { key: body.key },
      update: { value: body.value, description: body.description },
      create: { key: body.key, value: body.value, description: body.description || '' }
    });
    return { success: true, data: updated };
  }

  // 10. Dashboard Stats
  @Get('dashboard/stats')
  async getDashboardStats() {
    try {
      const [
        categoriesCount,
        subcategoriesCount,
        audioTracksCount,
        devotionalItemsCount,
        languagesCount,
        panchangamCount,
        festivalsCount,
        settingsCount,
        usersCount,
        languagesList,
        recentAuditLogs
      ] = await Promise.all([
        this.prisma.contentCategory.count({ where: { parentId: null, isArchived: false } }).catch(() => 0),
        this.prisma.contentCategory.count({ where: { parentId: { not: null }, isArchived: false } }).catch(() => 0),
        this.prisma.contentCategory.count({ where: { isAudio: true, isArchived: false } }).catch(() => 0),
        this.prisma.devotionalContent.count().catch(() => 0),
        this.prisma.language.count().catch(() => 0),
        this.prisma.panchangamEntry.count().catch(() => 0),
        this.prisma.festival.count().catch(() => 0),
        this.prisma.appSetting.count().catch(() => 0),
        this.prisma.appUser.count().catch(() => 0),
        this.prisma.language.findMany().catch(() => []),
        this.prisma.adminAuditLog.findMany({
          take: 5,
          orderBy: { createdAt: 'desc' },
          include: { admin: true }
        }).catch(() => [])
      ]);

      return {
        totalUsers: usersCount,
        activeUsers: usersCount,
        totalLanguages: languagesCount || 6,
        activeCategories: categoriesCount,
        activeSubcategories: subcategoriesCount,
        publishedDevotionalItems: devotionalItemsCount,
        totalAudioFiles: audioTracksCount,
        panchangamEvents: panchangamCount,
        activeFestivals: festivalsCount,
        publishedCmsPages: settingsCount,
        systemHealth: 'HEALTHY_SYNCED',
        database: 'MySQL 8.0 Connected (Prisma)',
        astronomyEngine: 'Verified Astronomical Active',
        supportedLanguages: (languagesList && languagesList.length > 0 ? languagesList : [
          { id: 1, code: 'te', name: 'Telugu', status: 'ACTIVE', completion: 100 },
          { id: 2, code: 'en', name: 'English', status: 'ACTIVE', completion: 100 },
          { id: 3, code: 'kn', name: 'Kannada', status: 'ACTIVE', completion: 100 },
          { id: 4, code: 'ta', name: 'Tamil', status: 'ACTIVE', completion: 100 },
          { id: 5, code: 'hi', name: 'Hindi', status: 'ACTIVE', completion: 100 },
          { id: 6, code: 'ml', name: 'Malayalam', status: 'ACTIVE', completion: 100 },
        ]).map((l: any) => ({
          id: l.id,
          code: l.code,
          name: l.name,
          status: 'ACTIVE',
          completion: 100
        })),
        recentAuditLogs: recentAuditLogs || []
      };
    } catch (err: any) {
      console.warn('[DashboardStats] Fallback stats served due to DB issue:', err?.message || err);
      return {
        totalUsers: 0,
        activeUsers: 0,
        totalLanguages: 6,
        activeCategories: 0,
        activeSubcategories: 0,
        publishedDevotionalItems: 0,
        totalAudioFiles: 0,
        panchangamEvents: 0,
        activeFestivals: 0,
        publishedCmsPages: 0,
        systemHealth: 'ONLINE_FALLBACK',
        database: 'Reconnecting',
        astronomyEngine: 'Active',
        supportedLanguages: [
          { id: 1, code: 'te', name: 'Telugu', status: 'ACTIVE', completion: 100 },
          { id: 2, code: 'en', name: 'English', status: 'ACTIVE', completion: 100 },
          { id: 3, code: 'kn', name: 'Kannada', status: 'ACTIVE', completion: 100 },
          { id: 4, code: 'ta', name: 'Tamil', status: 'ACTIVE', completion: 100 },
          { id: 5, code: 'hi', name: 'Hindi', status: 'ACTIVE', completion: 100 },
          { id: 6, code: 'ml', name: 'Malayalam', status: 'ACTIVE', completion: 100 },
        ],
        recentAuditLogs: []
      };
    }
  }

  // 11. User Management (Customer / Devotee DB-driven endpoints)
  @Get('users')
  async getUsers(
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('accountStatus') accountStatus?: string,
    @Query('customerOnly') customerOnly?: string,
    @Query('lang') lang: string = 'en',
  ) {
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const take = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const skip = (pageNum - 1) * take;
    const targetLang = (lang || 'en').toLowerCase().trim();

    const where: any = {};
    if (status === 'soft_deleted') {
      where.isDeleted = true;
    } else if (status === 'deletion_requested') {
      where.deletionRequested = true;
      where.isDeleted = false;
    } else if (status === 'active') {
      where.isDeleted = false;
    }

    const acctFilter = String(accountStatus || '').trim().toUpperCase();
    if (acctFilter === 'ACTIVE') {
      where.isSuspended = false;
    } else if (acctFilter === 'INACTIVE') {
      where.isSuspended = true;
    }

    if (customerOnly === 'true') {
      where.templeMemberships = { none: {} };
      where.dharmaKarthaStatus = 'NONE';
      where.userRoles = { none: { role: { code: 'DHARMA_KARTHA' } } };
    }

    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { phoneNumber: { contains: q } },
        { fullName: { contains: q } },
        { email: { contains: q } },
        { city: { contains: q } },
        { state: { contains: q } },
        { district: { contains: q } },
        { pincode: { contains: q } },
        { deviceUuid: { contains: q } },
      ];
    }

    try {
      const [totalRecords, users] = await Promise.all([
        this.prisma.appUser.count({ where }),
        this.prisma.appUser.findMany({
          where,
          skip,
          take,
          include: {
            rashi: {
              include: {
                translations: {
                  where: { language: { code: targetLang } },
                },
              },
            },
            nakshatra: {
              include: {
                translations: {
                  where: { language: { code: targetLang } },
                },
              },
            },
          },
          orderBy: { updatedAt: 'desc' },
        }),
      ]);

      const mapped = users.map((u: any) => {
        const { passwordHash, passwordAlgo, ...safeUser } = u;
        return {
          ...safeUser,
          mobileVerified: Boolean(u.mobileVerified),
          emailVerified: Boolean(u.emailVerified),
          hasPassword: Boolean(passwordHash),
          passwordUpdatedAt: u.passwordUpdatedAt || null,
          linkedProviders: [
            u.phoneNumber ? 'MOBILE' : null,
            u.email && u.emailVerified ? 'EMAIL' : null,
            u.googleId ? 'GOOGLE' : null,
            u.appleId ? 'APPLE' : null,
          ].filter(Boolean),
          dateOfBirth: u.dateOfBirth ? new Date(u.dateOfBirth).toISOString().split('T')[0] : null,
          rashiName: u.rashi?.translations?.[0]?.name || u.rashi?.code || null,
          nakshatraName: u.nakshatra?.translations?.[0]?.name || u.nakshatra?.code || null,
        };
      });

      return {
        data: mapped,
        meta: {
          page: pageNum,
          limit: take,
          totalRecords,
          totalPages: Math.max(1, Math.ceil(totalRecords / take)),
          hasNextPage: pageNum < Math.ceil(totalRecords / take),
          hasPreviousPage: pageNum > 1,
        },
      };
    } catch (err: any) {
      console.warn('[Admin] getUsers Prisma query fallback to raw SQL:', err?.message || err);
      try {
        const rows: any[] = await this.prisma.$queryRawUnsafe(
          'SELECT * FROM `app_users` ORDER BY `id` DESC',
        );

        let filtered = Array.isArray(rows) ? rows : [];
        if (status === 'soft_deleted') {
          filtered = filtered.filter((u: any) => Boolean(u.is_deleted));
        } else if (status === 'deletion_requested') {
          filtered = filtered.filter((u: any) => Boolean(u.deletion_requested) && !Boolean(u.is_deleted));
        } else if (status === 'active') {
          filtered = filtered.filter((u: any) => !Boolean(u.is_deleted));
        }

        if (customerOnly === 'true') {
          try {
            const memberships: any[] = await this.prisma.$queryRawUnsafe(
              'SELECT DISTINCT `user_id` FROM `temple_memberships`',
            );
            const dkIds = new Set(memberships.map((m: any) => Number(m.user_id)));
            filtered = filtered.filter((u: any) => !dkIds.has(Number(u.id)));
          } catch (_) {
            // temple_memberships table may not exist in this DB
          }
        }

        if (search && search.trim()) {
          const q = search.trim().toLowerCase();
          filtered = filtered.filter((u: any) =>
            [
              u.phone_number,
              u.full_name,
              u.email,
              u.city,
              u.state,
              u.district,
              u.pincode,
              u.device_uuid,
            ].some((val) => val && String(val).toLowerCase().includes(q)),
          );
        }

        const totalRecords = filtered.length;
        const sliced = filtered.slice(skip, skip + take);

        const mapped = sliced.map((u: any) => ({
          id: Number(u.id),
          phoneNumber: u.phone_number ?? null,
          email: u.email ?? null,
          fullName: u.full_name ?? null,
          deviceUuid: u.device_uuid ?? null,
          preferredLang: u.preferred_lang || 'te',
          dateOfBirth: u.date_of_birth ? new Date(u.date_of_birth).toISOString().split('T')[0] : null,
          gender: u.gender ?? null,
          rashiId: u.rashi_id != null ? Number(u.rashi_id) : null,
          nakshatraId: u.nakshatra_id != null ? Number(u.nakshatra_id) : null,
          profileImageUrl: u.profile_image_url ?? null,
          addressLine: u.address_line ?? null,
          state: u.state ?? null,
          district: u.district ?? null,
          city: u.city ?? null,
          pincode: u.pincode ?? null,
          devotionalUpdatesEnabled: u.devotional_updates_enabled !== undefined ? Boolean(u.devotional_updates_enabled) : true,
          profileOnboardingStatus: u.profile_onboarding_status ?? null,
          isSuspended: Boolean(u.is_suspended),
          status: Boolean(u.is_suspended) ? 'INACTIVE' : 'ACTIVE',
          isDeleted: Boolean(u.is_deleted),
          deletionRequested: Boolean(u.deletion_requested),
          createdAt: u.created_at,
          updatedAt: u.updated_at,
        }));

        return {
          data: mapped,
          meta: {
            page: pageNum,
            limit: take,
            totalRecords,
            totalPages: Math.max(1, Math.ceil(totalRecords / take)),
            hasNextPage: pageNum < Math.ceil(totalRecords / take),
            hasPreviousPage: pageNum > 1,
          },
        };
      } catch (rawErr: any) {
        console.error('[Admin] getUsers raw SQL error:', rawErr?.message || rawErr);
        return {
          data: [],
          error: rawErr?.message || 'Database query failed',
          meta: {
            page: pageNum,
            limit: take,
            totalRecords: 0,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        };
      }
    }
  }

  // 11b. Specific Endpoint: Pending Account Deletion Requests
  @Get('users/deletion-requests')
  async getDeletionRequests() {
    try {
      const requests = await this.prisma.appUser.findMany({
        where: {
          deletionRequested: true,
        },
        orderBy: { deletionRequestedAt: 'desc' },
      });
      return { success: true, count: requests.length, data: requests };
    } catch {
      return { success: true, count: 0, data: [] };
    }
  }

  // 11b-2. Specific Endpoint: Dismiss/Cancel User Deletion Request
  @Post('users/:id/dismiss-deletion-request')
  async dismissDeletionRequest(@Param('id') id: string) {
    const userId = Number(id);
    if (!userId) {
      throw new BadRequestException('Invalid user ID');
    }
    try {
      await this.prisma.appUser.update({
        where: { id: userId },
        data: {
          deletionRequested: false,
          deletionReason: null,
        },
      });
      return { success: true, message: 'Devotee deletion request dismissed successfully.' };
    } catch (e: any) {
      throw new BadRequestException(e?.message || 'Failed to dismiss deletion request');
    }
  }

  // 11c. Specific Endpoint: Soft Deleted Users List
  @Get('users/soft-deleted')
  async getSoftDeletedUsers() {
    try {
      const softDeleted = await this.prisma.appUser.findMany({
        where: {
          isDeleted: true,
        },
        orderBy: { deletedAt: 'desc' },
      });
      return { success: true, count: softDeleted.length, data: softDeleted };
    } catch {
      return { success: true, count: 0, data: [] };
    }
  }

  // 11c-2. Get Single Customer (AppUser) by ID directly from DB
  @Get('users/:id')
  async getUserById(@Param('id') id: string, @Query('lang') lang: string = 'en') {
    const userId = Number(id);
    if (!Number.isFinite(userId)) {
      throw new NotFoundException('Customer user not found');
    }
    const targetLang = (lang || 'en').toLowerCase().trim();
    try {
      const user: any = await this.prisma.appUser.findUnique({
        where: { id: userId },
        include: {
          rashi: {
            include: {
              translations: {
                where: { language: { code: targetLang } },
              },
            },
          },
          nakshatra: {
            include: {
              translations: {
                where: { language: { code: targetLang } },
              },
            },
          },
        },
      });
      if (!user) {
        throw new NotFoundException('Customer user not found');
      }
      const { passwordHash, passwordAlgo, ...safeUser } = user;
      return {
        success: true,
        data: {
          ...safeUser,
          mobileVerified: Boolean(user.mobileVerified),
          emailVerified: Boolean(user.emailVerified),
          hasPassword: Boolean(passwordHash),
          passwordUpdatedAt: user.passwordUpdatedAt || null,
          linkedProviders: [
            user.phoneNumber ? 'MOBILE' : null,
            user.email && user.emailVerified ? 'EMAIL' : null,
            user.googleId ? 'GOOGLE' : null,
            user.appleId ? 'APPLE' : null,
          ].filter(Boolean),
          dateOfBirth: user.dateOfBirth ? new Date(user.dateOfBirth).toISOString().split('T')[0] : null,
          rashiName: user.rashi?.translations?.[0]?.name || user.rashi?.code || null,
          nakshatraName: user.nakshatra?.translations?.[0]?.name || user.nakshatra?.code || null,
        },
      };
    } catch (err: any) {
      if (err instanceof NotFoundException) throw err;
      console.warn('[Admin] getUserById raw SQL fallback:', err?.message || err);
      const rows: any[] = await this.prisma.$queryRawUnsafe(
        'SELECT * FROM `app_users` WHERE `id` = ? LIMIT 1',
        userId,
      );
      if (!rows || rows.length === 0) {
        throw new NotFoundException('Customer user not found');
      }
      const u = rows[0];
      return {
        success: true,
        data: {
          id: u.id,
          phoneNumber: u.phone_number,
          email: u.email,
          fullName: u.full_name,
          deviceUuid: u.device_uuid,
          preferredLang: u.preferred_lang || 'te',
          dateOfBirth: u.date_of_birth ? new Date(u.date_of_birth).toISOString().split('T')[0] : null,
          gender: u.gender,
          rashiId: u.rashi_id,
          nakshatraId: u.nakshatra_id,
          profileImageUrl: u.profile_image_url,
          addressLine: u.address_line,
          state: u.state,
          district: u.district,
          city: u.city,
          pincode: u.pincode,
          devotionalUpdatesEnabled: Boolean(u.devotional_updates_enabled),
          profileOnboardingStatus: u.profile_onboarding_status,
          isSuspended: Boolean(u.is_suspended),
          status: Boolean(u.is_suspended) ? 'INACTIVE' : 'ACTIVE',
          isDeleted: Boolean(u.is_deleted),
          createdAt: u.created_at,
          updatedAt: u.updated_at,
        },
      };
    }
  }

  // 11c-3. Update Customer (AppUser) by ID directly in DB
  @Put('users/:id')
  async updateUser(@Param('id') id: string, @Body() body: any) {
    const userId = Number(id);
    const existing = await this.prisma.appUser.findUnique({ where: { id: userId } });
    if (!existing) {
      throw new NotFoundException('Customer user not found');
    }

    const updateData: any = {};
    if (body.fullName !== undefined) updateData.fullName = body.fullName ? String(body.fullName).trim() : null;
    if (body.email !== undefined) updateData.email = body.email ? String(body.email).trim() : null;
    if (body.phoneNumber !== undefined) updateData.phoneNumber = body.phoneNumber ? String(body.phoneNumber).trim() : null;
    if (body.gender !== undefined) updateData.gender = body.gender ? String(body.gender).trim() : null;
    if (body.dateOfBirth !== undefined) {
      updateData.dateOfBirth = body.dateOfBirth ? new Date(String(body.dateOfBirth).split('T')[0] + 'T00:00:00.000Z') : null;
    }
    if (body.rashiId !== undefined) updateData.rashiId = body.rashiId ? Number(body.rashiId) : null;
    if (body.nakshatraId !== undefined) updateData.nakshatraId = body.nakshatraId ? Number(body.nakshatraId) : null;
    if (body.profileImageUrl !== undefined) updateData.profileImageUrl = body.profileImageUrl ? String(body.profileImageUrl).trim() : null;
    if (body.addressLine !== undefined) updateData.addressLine = body.addressLine ? String(body.addressLine).trim() : null;
    if (body.state !== undefined) updateData.state = body.state ? String(body.state).trim() : null;
    if (body.district !== undefined) updateData.district = body.district ? String(body.district).trim() : null;
    if (body.city !== undefined) updateData.city = body.city ? String(body.city).trim() : null;
    if (body.pincode !== undefined) updateData.pincode = body.pincode ? String(body.pincode).trim() : null;
    if (body.preferredLang !== undefined) updateData.preferredLang = String(body.preferredLang).trim();
    if (body.devotionalUpdatesEnabled !== undefined) updateData.devotionalUpdatesEnabled = Boolean(body.devotionalUpdatesEnabled);
    if (body.status !== undefined) {
      updateData.isSuspended = String(body.status).toUpperCase() === 'INACTIVE';
    } else if (body.isSuspended !== undefined) {
      updateData.isSuspended = Boolean(body.isSuspended);
    }

    const updated = await this.prisma.appUser.update({
      where: { id: userId },
      data: updateData,
    });

    if (updateData.isSuspended === true) {
      await this.prisma.userSession
        .updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() },
        })
        .catch(() => {});
    }

    return {
      success: true,
      message: 'Customer record updated successfully.',
      data: {
        ...updated,
        status: updated.isSuspended ? 'INACTIVE' : 'ACTIVE',
      },
    };
  }

  // 11c-3b. Update User (Devotee / Dharma Kartha) Active/Inactive Status
  @Patch('users/:id/status')
  async updateUserStatus(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id') id: string,
    @Body()
    body: {
      userId?: number;
      id?: number;
      userType?: 'DEVOTEE' | 'DHARMA_KARTHA' | string;
      status?: 'ACTIVE' | 'INACTIVE';
      isSuspended?: boolean;
    },
  ) {
    const userId = Number(body?.userId ?? body?.id ?? id);
    if (!userId || isNaN(userId)) {
      throw new BadRequestException('Valid user ID is required.');
    }

    const requestedSuspended =
      body?.status !== undefined
        ? String(body.status).toUpperCase() === 'INACTIVE'
        : body?.isSuspended !== undefined
          ? Boolean(body.isSuspended)
          : undefined;

    const existing = await this.prisma.appUser.findUnique({ where: { id: userId } });
    if (!existing) {
      const fallbackUpdated = this.dkService.setFallbackDharmaKarthaStatus(
        userId,
        requestedSuspended,
      );
      if (fallbackUpdated) {
        return {
          success: true,
          message: `Account status updated to ${fallbackUpdated.isSuspended ? 'Inactive' : 'Active'}.`,
          data: {
            ...fallbackUpdated,
            status: fallbackUpdated.isSuspended ? 'INACTIVE' : 'ACTIVE',
          },
        };
      }
      throw new NotFoundException('User not found.');
    }

    const nextSuspended =
      requestedSuspended !== undefined ? requestedSuspended : !existing.isSuspended;

    const updated = await this.prisma.appUser.update({
      where: { id: userId },
      data: { isSuspended: nextSuspended },
      select: {
        id: true,
        fullName: true,
        phoneNumber: true,
        email: true,
        isSuspended: true,
      },
    });

    if (nextSuspended) {
      await this.prisma.userSession
        .updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() },
        })
        .catch(() => {});
    }

    try {
      await this.prisma.adminAuditLog.create({
        data: {
          adminId: admin.id,
          action: nextSuspended ? 'USER_SET_INACTIVE' : 'USER_SET_ACTIVE',
          targetType: 'APP_USER',
          targetId: String(userId),
          detailsJson: JSON.stringify({
            updatedBy: admin.email,
            status: nextSuspended ? 'INACTIVE' : 'ACTIVE',
            updatedAt: new Date().toISOString(),
          }),
        },
      });
    } catch {}

    return {
      success: true,
      message: `Account status updated to ${nextSuspended ? 'Inactive' : 'Active'}.`,
      data: {
        ...updated,
        status: updated.isSuspended ? 'INACTIVE' : 'ACTIVE',
      },
    };
  }

  // 11c-4. Bulk Delete Customer (AppUser) records
  @Post('users/bulk-delete')
  async bulkDeleteUsers(@Body() body: { ids: number[] }) {
    const ids = Array.isArray(body?.ids) ? body.ids.map(Number).filter(Number.isFinite) : [];
    if (ids.length === 0) {
      return { success: false, message: 'No customer IDs provided.' };
    }
    const result = await this.prisma.appUser.deleteMany({
      where: { id: { in: ids } },
    });
    return {
      success: true,
      deletedCount: result.count,
      message: `${result.count} customer record(s) deleted from database.`,
    };
  }

  // 11d. Dharma Kartha Records with full Temple details (Events, Festivals, Contact, Timings & Aarthi, Gallery, Speciality, About)
  @Post('dharma-karthas/:id/review')
  async reviewDharmaKarthaAccount(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id') id: string,
    @Body() body: { status: 'APPROVED' | 'REJECTED' | 'SUSPENDED' | 'PENDING'; notes?: string },
  ) {
    const userId = parseInt(id, 10);
    if (!userId || isNaN(userId)) {
      throw new BadRequestException('Valid Dharma Kartha user ID is required.');
    }
    const allowedStatuses = new Set(['APPROVED', 'REJECTED', 'SUSPENDED', 'PENDING']);
    const nextStatus = (body?.status || '').toUpperCase();
    if (!allowedStatuses.has(nextStatus)) {
      throw new BadRequestException('Invalid status. Must be APPROVED, REJECTED, SUSPENDED, or PENDING.');
    }

    const updated = await this.prisma.appUser.update({
      where: { id: userId },
      data: {
        dharmaKarthaStatus: nextStatus,
      },
      select: {
        id: true,
        fullName: true,
        phoneNumber: true,
        email: true,
        dharmaKarthaStatus: true,
      },
    });

    try {
      await this.prisma.adminAuditLog.create({
        data: {
          adminId: admin.id,
          action: `DHARMA_KARTHA_${nextStatus}`,
          targetType: 'APP_USER',
          targetId: String(userId),
          detailsJson: JSON.stringify({
            reviewedBy: admin.email,
            status: nextStatus,
            notes: body?.notes || '',
            reviewedAt: new Date().toISOString(),
          }),
        },
      });
    } catch { }

    return {
      success: true,
      message: `Dharma Kartha status updated to ${nextStatus}.`,
      data: updated,
    };
  }

  @Get('dharma-karthas')
  async getDharmaKarthas(
    @Query('search') search?: string,
    @Query('accountStatus') accountStatus?: string,
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20',
  ) {
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const take = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const skip = (pageNum - 1) * take;
    const acctFilter = String(accountStatus || '').trim().toUpperCase();

    try {
      // Find all Dharma Karthas with their memberships and full temple associations
      const whereClause: any = {};
      if (search && search.trim()) {
        const q = search.trim();
        whereClause.OR = [
          { user: { fullName: { contains: q } } },
          { user: { phoneNumber: { contains: q } } },
          { user: { email: { contains: q } } },
          { user: { city: { contains: q } } },
          { user: { state: { contains: q } } },
          { temple: { name: { contains: q } } },
          { temple: { city: { contains: q } } },
          { temple: { state: { contains: q } } },
        ];
      }
      if (acctFilter === 'ACTIVE') {
        whereClause.user = { ...(whereClause.user || {}), isSuspended: false };
      } else if (acctFilter === 'INACTIVE') {
        whereClause.user = { ...(whereClause.user || {}), isSuspended: true };
      }

      let memberships: any[] = [];
      let dbReachable = false;
      try {
        memberships = await (this.prisma as any).templeMembership.findMany({
          where: Object.keys(whereClause).length > 0 ? whereClause : undefined,
          include: {
            user: {
              select: {
                id: true,
                fullName: true,
                phoneNumber: true,
                email: true,
                city: true,
                state: true,
                profileImageUrl: true,
                createdAt: true,
                isSuspended: true,
                addressLine: true,
              },
            },
            temple: {
              include: {
                timings: {
                  orderBy: { sortOrder: 'asc' },
                },
                festivals: {
                  orderBy: { startDate: 'asc' },
                },
                events: {
                  orderBy: { startDate: 'asc' },
                },
                gallery: {
                  orderBy: { sortOrder: 'asc' },
                },
              },
            },
          },
          orderBy: { id: 'desc' },
        });
        dbReachable = true;
      } catch (membershipErr) {
        console.warn('[AdminController.getDharmaKarthas] Full membership include failed, retrying without child relations:', (membershipErr as any)?.message);
        try {
          memberships = await (this.prisma as any).templeMembership.findMany({
            where: Object.keys(whereClause).length > 0 ? whereClause : undefined,
            include: {
              user: {
                select: {
                  id: true,
                  fullName: true,
                  phoneNumber: true,
                  email: true,
                  city: true,
                  state: true,
                  profileImageUrl: true,
                  createdAt: true,
                  isSuspended: true,
                  addressLine: true,
                },
              },
              temple: true,
            },
            orderBy: { id: 'desc' },
          });
          dbReachable = true;
        } catch (fallbackMembershipErr) {
          console.warn('[AdminController.getDharmaKarthas] Membership query failed:', (fallbackMembershipErr as any)?.message);
        }
      }

      // Group by Dharma Kartha User
      const userMap = new Map<number, any>();
      for (const m of memberships) {
        if (!m.user) continue;
        const uid = m.user.id;
        if (!userMap.has(uid)) {
          userMap.set(uid, {
            id: m.user.id,
            fullName: m.user.fullName || 'Dharma Kartha',
            phoneNumber: m.user.phoneNumber,
            email: m.user.email,
            city: m.user.city || m.temple?.city || 'Hyderabad',
            state: m.user.state || m.temple?.state || 'Telangana',
            profileImageUrl: m.user.profileImageUrl || '/images/ayyappa-icon.jpg',
            createdAt: m.user.createdAt,
            isSuspended: m.user.isSuspended,
            status: m.user.isSuspended ? 'INACTIVE' : 'ACTIVE',
            membershipRole: m.role || 'OWNER',
            membershipStatus: m.status || 'APPROVED',
            temples: [],
          });
        }
        if (m.temple) {
          const uRecord = userMap.get(uid);
          if (!uRecord.temples.some((t: any) => t.id === m.temple.id)) {
            uRecord.temples.push({
              id: m.temple.id,
              slug: m.temple.slug,
              name: m.temple.name,
              alternateName: m.temple.alternateName || '',
              primaryDeity: m.temple.primaryDeity,
              shortDescription: m.temple.shortDescription || '',
              about: m.temple.about || '',
              history: m.temple.history || '',
              speciality: m.temple.speciality || '',
              // Official Administrative Contact
              officePhone: m.temple.officePhone || '',
              officialEmail: m.temple.officialEmail || '',
              officialWebsite: m.temple.officialWebsite || '',
              address: m.temple.address || '',
              city: m.temple.city,
              district: m.temple.district || '',
              state: m.temple.state,
              country: m.temple.country || 'India',
              pincode: m.temple.pincode || '',
              mapsUrl: m.temple.mapsUrl || '',
              // Media & Imagery
              heroImageUrl: m.temple.heroImageUrl || '',
              gopuramImageUrl: m.temple.gopuramImageUrl || '',
              status: m.temple.status || 'PUBLISHED',
              isVerified: m.temple.isVerified,
              membershipRole: m.role,
              membershipStatus: m.status,
              // Modules
              timings: m.temple.timings || [],
              festivals: m.temple.festivals || [],
              events: m.temple.events || [],
              gallery: m.temple.gallery || [],
            });
          }
        }
      }

      // Also include registered Dharma Kartha users who haven't created a temple membership yet
      let dkUsers: any[] = [];
      try {
        const dkUserWhere: any = {
          isDeleted: false,
          OR: [
            { userRoles: { some: { role: { code: 'DHARMA_KARTHA' } } } },
            { dharmaKarthaStatus: { not: 'NONE' } },
          ],
        };
        if (acctFilter === 'ACTIVE') dkUserWhere.isSuspended = false;
        if (acctFilter === 'INACTIVE') dkUserWhere.isSuspended = true;
        if (search && search.trim()) {
          const q = search.trim();
          dkUserWhere.AND = [
            {
              OR: [
                { fullName: { contains: q } },
                { phoneNumber: { contains: q } },
                { email: { contains: q } },
                { city: { contains: q } },
                { state: { contains: q } },
              ],
            },
          ];
        }
        dkUsers = await this.prisma.appUser.findMany({
          where: dkUserWhere,
          orderBy: { id: 'desc' },
        });
        dbReachable = true;
      } catch (dkUserErr) {
        console.warn('[AdminController.getDharmaKarthas] Prisma dkUsers query failed, using raw SQL DB query:', (dkUserErr as any)?.message);
        try {
          const rows: any[] = await this.prisma.$queryRawUnsafe(
            `SELECT DISTINCT u.id, u.full_name AS fullName, u.phone_number AS phoneNumber, u.email, u.city, u.state, u.profile_image_url AS profileImageUrl, u.created_at AS createdAt, u.is_suspended AS isSuspended, u.dharma_kartha_status AS dharmaKarthaStatus
             FROM app_users u
             LEFT JOIN user_roles ur ON ur.user_id = u.id
             LEFT JOIN roles r ON r.id = ur.role_id
             WHERE u.is_deleted = 0
               AND (r.code = 'DHARMA_KARTHA' OR u.dharma_kartha_status <> 'NONE')
             ORDER BY u.id DESC`,
          );
          dkUsers = rows || [];
          dbReachable = true;
        } catch {
          const rows: any[] = await this.prisma.$queryRawUnsafe(
            `SELECT id, full_name AS fullName, phone_number AS phoneNumber, email, city, state, profile_image_url AS profileImageUrl, created_at AS createdAt, is_suspended AS isSuspended, dharma_kartha_status AS dharmaKarthaStatus
             FROM app_users
             WHERE is_deleted = 0 AND dharma_kartha_status <> 'NONE'
             ORDER BY id DESC`,
          );
          dkUsers = rows || [];
          dbReachable = true;
        }
      }

      const searchLower = search && search.trim() ? search.trim().toLowerCase() : '';
      for (const u of dkUsers) {
        const uid = Number(u.id);
        const suspended = Boolean(u.isSuspended);
        if (acctFilter === 'ACTIVE' && suspended) continue;
        if (acctFilter === 'INACTIVE' && !suspended) continue;
        if (searchLower) {
          const hay = [u.fullName, u.phoneNumber, u.email, u.city, u.state]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(searchLower)) continue;
        }
        if (!userMap.has(uid)) {
          userMap.set(uid, {
            id: uid,
            fullName: u.fullName || 'Dharma Kartha',
            phoneNumber: u.phoneNumber,
            email: u.email,
            city: u.city || 'Hyderabad',
            state: u.state || 'Telangana',
            profileImageUrl: u.profileImageUrl || '/images/ayyappa-icon.jpg',
            createdAt: u.createdAt,
            isSuspended: suspended,
            status: suspended ? 'INACTIVE' : 'ACTIVE',
            membershipRole: 'OWNER',
            membershipStatus: u.dharmaKarthaStatus || 'PENDING',
            temples: [],
          });
        }
      }

      if (!dbReachable) {
        throw new Error('Database unreachable for Dharma Karthas');
      }

      const allRecords = Array.from(userMap.values()).sort((a, b) => Number(b.id) - Number(a.id));
      const paginated = allRecords.slice(skip, skip + take);

      return {
        success: true,
        data: paginated,
        total: allRecords.length,
        meta: {
          page: pageNum,
          limit: take,
          totalRecords: allRecords.length,
          totalPages: Math.ceil(allRecords.length / take) || 1,
        },
      };
    } catch (err: any) {
      console.error('[AdminController.getDharmaKarthas] Failed to query Dharma Karthas:', err?.message);
      return {
        success: false,
        data: [],
        total: 0,
        message: err?.message || 'Failed to load Dharma Kartha records from database.',
        meta: {
          page: pageNum,
          limit: take,
          totalRecords: 0,
          totalPages: 1,
        },
      };
    }
  }

  // 11d. Action: Soft Delete a User Account
  @Post('users/:id/soft-delete')
  async softDeleteUser(@Param('id') id: string) {
    const userId = Number(id);
    const user = await this.prisma.appUser.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Devotee user account not found');

    const updated = await this.prisma.appUser.update({
      where: { id: userId },
      data: {
        isDeleted: true,
        deletedAt: new Date(),
        deletionRequested: false,
      },
    });

    try {
      await this.prisma.adminAuditLog.create({
        data: {
          action: 'USER_SOFT_DELETED',
          targetType: 'APP_USER',
          targetId: String(userId),
          detailsJson: JSON.stringify({
            userId,
            phone: user.phoneNumber,
            fullName: user.fullName,
            reason: user.deletionReason,
            deletedAt: new Date().toISOString(),
          }),
        },
      });
    } catch { }

    return {
      success: true,
      message: `User account #${userId} (${user.fullName || user.phoneNumber}) soft-deleted successfully.`,
      data: updated,
    };
  }

  // 11e. Action: Restore a Soft Deleted User Account
  @Post('users/:id/restore')
  async restoreUser(@Param('id') id: string) {
    const userId = Number(id);
    const user = await this.prisma.appUser.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Devotee user account not found');

    const updated = await this.prisma.appUser.update({
      where: { id: userId },
      data: {
        isDeleted: false,
        deletedAt: null,
        deletionRequested: false,
      },
    });

    try {
      await this.prisma.adminAuditLog.create({
        data: {
          action: 'USER_RESTORED',
          targetType: 'APP_USER',
          targetId: String(userId),
          detailsJson: JSON.stringify({
            userId,
            phone: user.phoneNumber,
            fullName: user.fullName,
            restoredAt: new Date().toISOString(),
          }),
        },
      });
    } catch { }

    return {
      success: true,
      message: `User account #${userId} (${user.fullName || user.phoneNumber}) restored successfully.`,
      data: updated,
    };
  }

  // 11f. Action: Permanently Delete a User Account (GDPR/Compliance Purge)
  @Delete('users/:id/permanent-delete')
  async permanentlyDeleteUser(@Param('id') id: string) {
    const userId = Number(id);
    const user = await this.prisma.appUser.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Devotee user account not found');

    await this.prisma.appUser.delete({ where: { id: userId } });

    try {
      await this.prisma.adminAuditLog.create({
        data: {
          action: 'USER_PERMANENTLY_DELETED',
          targetType: 'APP_USER',
          targetId: String(userId),
          detailsJson: JSON.stringify({
            userId,
            phone: user.phoneNumber,
            fullName: user.fullName,
            purgedAt: new Date().toISOString(),
          }),
        },
      });
    } catch { }

    return {
      success: true,
      message: `User account #${userId} permanently purged from database.`,
    };
  }

  // 12. Audit Logs
  @Get('audit-logs')
  async getAuditLogs(
    @Query('page') page: string = '1',
    @Query('limit') limit: string = '20'
  ) {
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const take = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const skip = (pageNum - 1) * take;

    const [totalRecords, data] = await Promise.all([
      this.prisma.adminAuditLog.count(),
      this.prisma.adminAuditLog.findMany({
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: { admin: true }
      })
    ]);

    return {
      data,
      meta: {
        page: pageNum,
        limit: take,
        totalRecords,
        totalPages: Math.ceil(totalRecords / take),
        hasNextPage: pageNum < Math.ceil(totalRecords / take),
        hasPreviousPage: pageNum > 1
      }
    };
  }

  // 13. Settings, App Logo, Colors, Title, Description, App Store Links & Social Media
  @Get('settings/general')
  async getGeneralSettings() {
    const settingsMap: Record<string, string> = {};
    try {
      const settings = await this.prisma.appSetting.findMany({
        where: {
          key: {
            in: [
              'app_logo',
              'app_title',
              'app_tagline',
              'app_description',
              'theme_primary_color',
              'theme_secondary_color',
              'theme_background_color',
              'theme_surface_color',
              'app_play_store_url',
              'app_app_store_url',
              'social_youtube_url',
              'social_telegram_url',
              'social_instagram_url',
              'social_facebook_url',
              'social_whatsapp_url',
              'devotional_ticker'
            ]
          }
        }
      });

      if (Array.isArray(settings)) {
        settings.forEach(s => {
          settingsMap[s.key] = s.value;
        });
      }
    } catch (err: any) {
      console.warn('[Admin] getGeneralSettings DB query warning:', err?.message || err);
    }

    const rawLogo = settingsMap['app_logo'];
    const resolvedLogo = rawLogo
      ? (rawLogo.startsWith('http://') || rawLogo.startsWith('https://') || rawLogo.startsWith('data:')
        ? rawLogo
        : `https://backendapis.saranamayyappa.in${rawLogo.startsWith('/') ? '' : '/'}${rawLogo}`)
      : '/images/saranam-ayyappa-official-emblem.jpg';

    return {
      success: true,
      data: {
        app_logo: resolvedLogo,
        app_title: settingsMap['app_title'] || 'Saranam Ayyappa',
        app_tagline: settingsMap['app_tagline'] || 'Connect.. Pray.. Serve..',
        app_description: settingsMap['app_description'] || 'A sacred digital sanctuary and comprehensive devotional guide for Lord Ayyappa devotees and Dharma Karthas worldwide.',
        theme_primary_color: settingsMap['theme_primary_color'] || '#06452E',
        theme_secondary_color: settingsMap['theme_secondary_color'] || '#CAA049',
        theme_background_color: settingsMap['theme_background_color'] || '#F7F1E5',
        theme_surface_color: settingsMap['theme_surface_color'] || '#121212',
        app_play_store_url: settingsMap['app_play_store_url'] || 'https://play.google.com/store/apps/details?id=com.saranamayyappa.app',
        app_app_store_url: settingsMap['app_app_store_url'] || 'https://apps.apple.com/app/saranam-ayyappa/id123456789',
        social_youtube_url: settingsMap['social_youtube_url'] || 'https://www.youtube.com/@SaranamAyyappaOfficial',
        social_telegram_url: settingsMap['social_telegram_url'] || 'https://t.me/saranam_ayyappa_satsang',
        social_instagram_url: settingsMap['social_instagram_url'] || 'https://www.instagram.com/saranamayyappa_official',
        social_facebook_url: settingsMap['social_facebook_url'] || 'https://www.facebook.com/saranamayyappaportal',
        social_whatsapp_url: settingsMap['social_whatsapp_url'] || 'https://whatsapp.com/channel/saranamayyappa',
        devotional_ticker: settingsMap['devotional_ticker'] || ''
      }
    };
  }

  // Helper function to safely extract base64 image and save to disk
  private saveBase64Image(dataUrl: string, prefix = 'logo'): string {
    if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return dataUrl;
    try {
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx === -1) return dataUrl;

      const header = dataUrl.substring(0, commaIdx);
      const extMatch = header.match(/data:image\/([a-zA-Z0-9+]+)/);
      let ext = extMatch ? extMatch[1].toLowerCase() : 'png';
      if (ext === 'jpeg') ext = 'jpg';
      if (ext.includes('+')) ext = ext.split('+')[0];

      // Strip whitespace, line breaks, or carriage returns from base64 data
      const base64Data = dataUrl.substring(commaIdx + 1).replace(/\s+/g, '');
      const buffer = Buffer.from(base64Data, 'base64');
      if (!buffer || buffer.length === 0) return dataUrl;

      const fileName = `saranam-ayyappa-${prefix}-${Date.now()}.${ext}`;

      const uploadDir = path.join(process.cwd(), 'uploads');
      if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
      }

      const targetFilePath = path.join(uploadDir, fileName);
      fs.writeFileSync(targetFilePath, buffer);

      // Copy to public folders for instantaneous static availability
      const publicWebDir = path.join(process.cwd(), '..', '..', 'saranam-ayyappa-website', 'public', 'images');
      if (fs.existsSync(publicWebDir)) {
        try {
          fs.copyFileSync(targetFilePath, path.join(publicWebDir, fileName));
        } catch (e) {
          console.warn('Could not copy to website public dir:', e);
        }
      }

      const publicAdminDir = path.join(process.cwd(), '..', 'admin-panel', 'public', 'images');
      if (fs.existsSync(publicAdminDir)) {
        try {
          fs.copyFileSync(targetFilePath, path.join(publicAdminDir, fileName));
        } catch (e) {
          console.warn('Could not copy to admin-panel public dir:', e);
        }
      }

      const backendBase = process.env.API_PUBLIC_BASE_URL || 'https://backendapis.saranamayyappa.in';
      return `${backendBase}/uploads/${fileName}`;
    } catch (err) {
      console.warn('Base64 decode warning:', err);
      return dataUrl;
    }
  }

  @Post('settings/general')
  async updateGeneralSettings(@Body() body: {
    app_logo?: string;
    app_title?: string;
    app_tagline?: string;
    app_description?: string;
    theme_primary_color?: string;
    theme_secondary_color?: string;
    theme_background_color?: string;
    theme_surface_color?: string;
    app_play_store_url?: string;
    app_app_store_url?: string;
    social_youtube_url?: string;
    social_telegram_url?: string;
    social_instagram_url?: string;
    social_facebook_url?: string;
    social_whatsapp_url?: string;
  }) {
    // If app_logo contains raw base64 data, convert to file on disk immediately
    if (body.app_logo && body.app_logo.startsWith('data:image/')) {
      body.app_logo = this.saveBase64Image(body.app_logo, 'logo');
    }

    const keys = [
      'app_logo',
      'app_title',
      'app_tagline',
      'app_description',
      'theme_primary_color',
      'theme_secondary_color',
      'theme_background_color',
      'theme_surface_color',
      'app_play_store_url',
      'app_app_store_url',
      'social_youtube_url',
      'social_telegram_url',
      'social_instagram_url',
      'social_facebook_url',
      'social_whatsapp_url'
    ] as const;

    for (const key of keys) {
      if (body[key] !== undefined && body[key] !== null) {
        await this.prisma.appSetting.upsert({
          where: { key },
          update: { value: String(body[key]) },
          create: {
            key,
            value: String(body[key]),
            description: `Brand setting: ${key}`
          }
        });
      }
    }

    try {
      const sanitizedBody = { ...body };
      if (sanitizedBody.app_logo && sanitizedBody.app_logo.startsWith('data:')) {
        sanitizedBody.app_logo = 'base64_image_data';
      }
      await this.prisma.adminAuditLog.create({
        data: {
          action: 'UPDATE_GENERAL_SETTINGS',
          targetType: 'AppSettings',
          targetId: 'branding_and_identity',
          detailsJson: JSON.stringify(sanitizedBody)
        }
      });
    } catch { }

    return {
      success: true,
      message: 'Platform identity, logo, colors, app links, and social links updated successfully!',
      logoUrl: body.app_logo
    };
  }

  // =========================================================
  // TEMPLE TYPES MANAGEMENT (CRUD for Admin Console)
  // =========================================================

  @Get('temple-types')
  async getTempleTypes() {
    const setting = await this.prisma.appSetting.findUnique({
      where: { key: 'temple_types' }
    });

    let types = [
      { id: 'MAIN_TEMPLE', name: 'Main Temple', description: 'Primary institutional shrine with full sanctum and daily scheduled poojas.' },
      { id: 'SUB_TEMPLE', name: 'Sub Temple', description: 'Branch temple or subsidiary shrine affiliated to a central trust.' },
      { id: 'MULTI_TEMPLE', name: 'Multi-Deity Temple Complex', description: 'Grand religious complex housing multiple sanctums and deities.' },
      { id: 'COMMUNITY_TEMPLE', name: 'Community Temple', description: 'Locally organized bhajana mandiram or residential colony shrine.' },
      { id: 'HERITAGE_SHRINE', name: 'Heritage Shrine', description: 'Ancient historic pilgrimage site or forest shrine.' },
    ];

    if (setting && setting.value) {
      try {
        const parsed = JSON.parse(setting.value);
        if (Array.isArray(parsed) && parsed.length > 0) {
          types = parsed;
        }
      } catch { }
    }

    return {
      success: true,
      data: types
    };
  }

  @Post('temple-types')
  async createTempleType(@Body() body: { id?: string; name: string; description?: string }) {
    if (!body.name || !body.name.trim()) {
      return { success: false, statusCode: 400, message: 'Temple type name is required.' };
    }

    const typeId = (body.id || body.name)
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');

    const setting = await this.prisma.appSetting.findUnique({ where: { key: 'temple_types' } });
    let types: any[] = [];
    if (setting && setting.value) {
      try { types = JSON.parse(setting.value); } catch { }
    }

    if (types.some(t => t.id === typeId)) {
      return { success: false, statusCode: 409, message: `Temple type with ID "${typeId}" already exists.` };
    }

    const newType = {
      id: typeId,
      name: body.name.trim(),
      description: body.description?.trim() || ''
    };
    types.push(newType);

    await this.prisma.appSetting.upsert({
      where: { key: 'temple_types' },
      update: { value: JSON.stringify(types) },
      create: { key: 'temple_types', value: JSON.stringify(types), description: 'Configurable temple categories' }
    });

    return {
      success: true,
      message: 'Temple type created successfully.',
      data: newType
    };
  }

  @Put('temple-types/:id')
  async updateTempleType(
    @Param('id') id: string,
    @Body() body: { name?: string; description?: string }
  ) {
    const setting = await this.prisma.appSetting.findUnique({ where: { key: 'temple_types' } });
    let types: any[] = [];
    if (setting && setting.value) {
      try { types = JSON.parse(setting.value); } catch { }
    }

    const index = types.findIndex(t => t.id === id);
    if (index === -1) {
      return { success: false, statusCode: 404, message: 'Temple type not found.' };
    }

    if (body.name) types[index].name = body.name.trim();
    if (body.description !== undefined) types[index].description = body.description.trim();

    await this.prisma.appSetting.update({
      where: { key: 'temple_types' },
      data: { value: JSON.stringify(types) }
    });

    return {
      success: true,
      message: 'Temple type updated successfully.',
      data: types[index]
    };
  }

  @Delete('temple-types/:id')
  async deleteTempleType(@Param('id') id: string) {
    const setting = await this.prisma.appSetting.findUnique({ where: { key: 'temple_types' } });
    let types: any[] = [];
    if (setting && setting.value) {
      try { types = JSON.parse(setting.value); } catch { }
    }

    const initialLength = types.length;
    types = types.filter(t => t.id !== id);

    if (types.length === initialLength) {
      return { success: false, statusCode: 404, message: 'Temple type not found.' };
    }

    await this.prisma.appSetting.update({
      where: { key: 'temple_types' },
      data: { value: JSON.stringify(types) }
    });

    return {
      success: true,
      message: 'Temple type deleted successfully.'
    };
  }

  // =========================================================
  // SACRED TEMPLES DIRECTORY CRUD (Admin Management)
  // =========================================================

  @Get('temples')
  async getTemples(
    @Query('lang') lang?: string,
    @Query('q') q?: string,
    @Query('deity') deity?: string,
    @Query('state') state?: string,
    @Query('includeInactive') includeInactive: string = 'true',
  ) {
    const data = await this.templesService.getTemples({
      lang,
      q,
      deity,
      state,
      includeInactive: includeInactive === 'true' || includeInactive === '1',
    });
    return {
      success: true,
      data,
      total: data.length,
    };
  }

  @Get('temples/discovery-audit')
  async getTemplesDiscoveryAudit(
    @Query('city') city?: string,
    @Query('district') district?: string,
    @Query('state') state?: string,
    @Query('deity') deity?: string,
    @Query('status') status?: string,
    @Query('missingCoordinates') missingCoordinates?: string,
    @Query('invalidCoordinates') invalidCoordinates?: string,
    @Query('featuredOnly') featuredOnly?: string,
    @Query('q') q?: string,
  ) {
    const where: any = {};
    if (city) where.city = { contains: city.trim() };
    if (district) where.district = { contains: district.trim() };
    if (state) where.state = { contains: state.trim() };
    if (deity) where.primaryDeity = { contains: deity.trim() };
    if (status && status !== 'ALL') where.status = status;
    if (featuredOnly === 'true') where.isFeatured = true;
    if (q && q.trim()) {
      where.OR = [
        { name: { contains: q.trim() } },
        { city: { contains: q.trim() } },
        { primaryDeity: { contains: q.trim() } },
      ];
    }

    const temples = await this.prisma.temple.findMany({
      where,
      include: {
        _count: {
          select: { timings: true, gallery: true, announcements: true, faqs: true, verificationDocs: true },
        },
      },
      orderBy: [{ isFeatured: 'desc' }, { id: 'desc' }],
      take: 200,
    });

    const enriched = temples
      .map((t) => {
        const lat = t.latitude !== null && t.latitude !== undefined ? Number(t.latitude) : null;
        const lng = t.longitude !== null && t.longitude !== undefined ? Number(t.longitude) : null;
        const hasMissingCoords = lat === null || lng === null;
        const hasInvalidCoords =
          !hasMissingCoords && (isNaN(lat!) || isNaN(lng!) || lat! < -90 || lat! > 90 || lng! < -180 || lng! > 180 || (lat === 0 && lng === 0));
        return {
          ...t,
          latitude: lat,
          longitude: lng,
          completeness: {
            hasCoordinates: !hasMissingCoords && !hasInvalidCoords,
            hasInvalidCoordinates: hasInvalidCoords,
            hasAddress: Boolean(t.address && t.address.trim()),
            hasPrimaryDeity: Boolean(t.primaryDeity && t.primaryDeity.trim()),
            hasImage: Boolean(t.heroImageUrl || t.gopuramImageUrl),
            hasTimings: (t._count?.timings || 0) > 0,
            hasVisitorInfo: Boolean(t.visitorInfoJson),
          },
        };
      })
      .filter((t) => {
        if (missingCoordinates === 'true' && t.completeness.hasCoordinates) return false;
        if (invalidCoordinates === 'true' && !t.completeness.hasInvalidCoordinates) return false;
        return true;
      });

    return { success: true, total: enriched.length, temples: enriched };
  }

  @Post('temples/:id/discovery-update')
  async updateTempleDiscoveryFields(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id') id: string,
    @Body()
    body: {
      latitude?: number | null;
      longitude?: number | null;
      coordinateVerified?: boolean;
      isFeatured?: boolean;
      templeType?: string;
      status?: string;
      verificationNotes?: string;
    },
  ) {
    const templeId = parseInt(id, 10);
    if (!templeId || isNaN(templeId)) {
      throw new BadRequestException('Valid temple ID is required.');
    }
    if (body.latitude !== undefined && body.latitude !== null) {
      if (isNaN(Number(body.latitude)) || Number(body.latitude) < -90 || Number(body.latitude) > 90) {
        throw new BadRequestException('Latitude must be between -90 and 90.');
      }
    }
    if (body.longitude !== undefined && body.longitude !== null) {
      if (isNaN(Number(body.longitude)) || Number(body.longitude) < -180 || Number(body.longitude) > 180) {
        throw new BadRequestException('Longitude must be between -180 and 180.');
      }
    }

    const updated = await this.prisma.temple.update({
      where: { id: templeId },
      data: {
        ...(body.latitude !== undefined ? { latitude: body.latitude } : {}),
        ...(body.longitude !== undefined ? { longitude: body.longitude } : {}),
        ...(body.coordinateVerified !== undefined ? { coordinateVerified: Boolean(body.coordinateVerified) } : {}),
        ...(body.isFeatured !== undefined ? { isFeatured: Boolean(body.isFeatured) } : {}),
        ...(body.templeType !== undefined ? { templeType: body.templeType } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.verificationNotes !== undefined ? { verificationNotes: body.verificationNotes.slice(0, 500) } : {}),
      },
    });

    try {
      await this.prisma.adminAuditLog.create({
        data: {
          adminId: admin.id,
          action: 'ADMIN_TEMPLE_DISCOVERY_UPDATE',
          targetType: 'TEMPLE',
          targetId: String(templeId),
          detailsJson: JSON.stringify({ updatedBy: admin.email, changes: body }),
        },
      });
    } catch { }

    return { success: true, temple: updated };
  }

  @Get('temples/:id/documents')
  async getTempleVerificationDocuments(@Param('id') id: string) {
    const templeId = parseInt(id, 10);
    const docs = await this.prisma.templeVerificationDocument.findMany({
      where: { templeId },
      include: { uploadedBy: { select: { id: true, fullName: true, phoneNumber: true, email: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return { success: true, documents: docs };
  }

  @Post('temples/:id/documents/:docId/review')
  async reviewTempleDocument(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id') id: string,
    @Param('docId') docId: string,
    @Body() body: { status: 'APPROVED' | 'REJECTED' | 'MORE_INFO_REQUIRED'; reviewNotes?: string },
  ) {
    const allowed = new Set(['APPROVED', 'REJECTED', 'MORE_INFO_REQUIRED']);
    const nextStatus = (body?.status || '').toUpperCase();
    if (!allowed.has(nextStatus)) {
      throw new BadRequestException('Invalid document review status.');
    }
    const updated = await this.prisma.templeVerificationDocument.update({
      where: { id: parseInt(docId, 10) },
      data: {
        status: nextStatus,
        reviewNotes: body?.reviewNotes?.slice(0, 500) || null,
        reviewedBy: admin.email,
        reviewedAt: new Date(),
      },
    });
    try {
      await this.prisma.adminAuditLog.create({
        data: {
          adminId: admin.id,
          action: `TEMPLE_DOC_${nextStatus}`,
          targetType: 'TEMPLE_DOCUMENT',
          targetId: `${id}:${docId}`,
          detailsJson: JSON.stringify({ reviewedBy: admin.email, reviewNotes: body?.reviewNotes || '' }),
        },
      });
    } catch { }
    return { success: true, document: updated };
  }

  @Get('temples/:id')
  async getTempleById(@Param('id') id: string, @Query('lang') lang?: string) {
    const data = await this.templesService.getTempleById(id, lang);
    return {
      success: true,
      data,
    };
  }

  @Post('temples')
  async createTemple(@Body() body: any) {
    const data = await this.templesService.createTemple(body);
    return {
      success: true,
      data,
      message: 'Sacred Temple created successfully.',
    };
  }

  @Put('temples/:id')
  async updateTemple(@Param('id') id: string, @Body() body: any) {
    const data = await this.templesService.updateTemple(id, body);
    return {
      success: true,
      data,
      message: 'Sacred Temple updated successfully.',
    };
  }

  @Delete('temples/:id')
  async deleteTemple(@Param('id') id: string) {
    const success = await this.templesService.deleteTemple(id);
    return {
      success,
      message: success ? 'Sacred Temple deleted successfully.' : 'Failed to delete Sacred Temple.',
    };
  }

  // =========================================================
  // DEVOTIONAL SERVICES (CATEGORY SERVICES) CRUD (View All, View by ID, Create, Update, Delete)
  // =========================================================

  @Get('category-services')
  async getCategoryServices(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('lang') lang?: string,
  ) {
    let allItems: any[] = [];
    const targetLang = (lang || 'en').toLowerCase().trim();

    // 1. Query dedicated category_services table from MySQL DB
    try {
      if ((this.prisma as any).categoryService) {
        const items = await (this.prisma as any).categoryService.findMany({
          orderBy: { displayOrder: 'asc' }
        });
        if (items && items.length > 0) {
          allItems = items.map((item: any) => ({
            id: item.serviceId,
            serviceId: item.serviceId,
            title: item.title,
            sub: item.sub || '',
            url: item.url,
            artwork: item.artwork || item.image || (item.serviceId === 'darshan' ? '/images/categories/art-live-trans.png' : ''),
            displayOrder: item.displayOrder,
            status: item.status || (item.isActive !== false ? 'active' : 'inactive'),
            isActive: item.status ? item.status === 'active' : (item.isActive ?? true)
          }));
        }
      }
    } catch (err: any) {
      console.warn('[Admin] categoryService table query notice:', err?.message || err);
    }

    // 2. Query dynamic app_settings for category_services in MySQL DB
    if (allItems.length === 0) {
      try {
        const setting = await this.prisma.appSetting.findUnique({ where: { key: 'category_services' } });
        if (setting && setting.value) {
          const parsed = JSON.parse(setting.value);
          if (Array.isArray(parsed) && parsed.length > 0) {
            allItems = parsed.map((item: any) => ({
              ...item,
              status: item.status || (item.isActive !== false ? 'active' : 'inactive'),
              isActive: item.status ? item.status === 'active' : (item.isActive ?? true)
            }));
          }
        }
      } catch (err: any) {
        console.warn('[Admin] app_settings query notice:', err?.message || err);
      }
    }

    // 3. Fallback to Root Categories from content_categories table in DB
    if (allItems.length === 0) {
      try {
        const rootCats = await this.prisma.contentCategory.findMany({
          where: { parentId: null, isArchived: false },
          orderBy: { displayOrder: 'asc' },
          include: { translations: true }
        });
        if (rootCats && rootCats.length > 0) {
          allItems = rootCats.map(cat => {
            const trans = cat.translations?.[0];
            return {
              id: cat.slug,
              serviceId: cat.slug,
              title: trans?.title || cat.slug,
              sub: trans?.description || '',
              url: '/subcategories',
              artwork: `/images/categories/art-${cat.slug}-trans.png`,
              displayOrder: cat.displayOrder,
              status: 'active',
              isActive: true
            };
          });
        }
      } catch (err: any) {
        console.warn('[Admin] content_categories fallback notice:', err?.message || err);
      }
    }

    // Dynamic subcategories count directly from MySQL DB
    try {
      const rootCats = await this.prisma.contentCategory.findMany({
        where: { parentId: null, isArchived: false },
        select: { id: true, slug: true, artwork: true, image: true }
      });
      const rootIdToSlug: Record<number, string> = {};
      const rootArtworkMap: Record<string, string> = {};
      for (const rc of rootCats) {
        rootIdToSlug[rc.id] = rc.slug;
        const art = (rc.artwork || rc.image || '').trim();
        if (art) {
          rootArtworkMap[rc.slug] = art;
          if (rc.slug === 'pooja-vidhanam') rootArtworkMap['pooja'] = art;
          if (rc.slug === 'divine-stotras') rootArtworkMap['stotras'] = art;
          if (rc.slug === 'daily-slokas') rootArtworkMap['slokas'] = art;
          if (rc.slug === 'bhajans-songs') {
            rootArtworkMap['bhajans'] = art;
            rootArtworkMap['songs'] = art;
          }
          if (rc.slug === 'temple-darshan') rootArtworkMap['darshan'] = art;
          if (rc.slug === 'sacred-temples') rootArtworkMap['temples'] = art;
          if (rc.slug === 'associated-sevas') {
            rootArtworkMap['annadanam'] = art;
            rootArtworkMap['sevas'] = art;
          }
        }
      }

      const allSubcats = await this.prisma.contentCategory.findMany({
        where: { parentId: { not: null }, isArchived: false },
        select: { id: true, slug: true, parentId: true }
      });

      const countsMap: Record<string, number> = {};
      for (const item of allSubcats) {
        const pid = Number(item.parentId);
        const parentSlug = rootIdToSlug[pid];
        if (parentSlug) {
          countsMap[parentSlug] = (countsMap[parentSlug] || 0) + 1;
        }
      }

      // Map alias keys so both short-slug and canonical slug match
      countsMap['pooja'] = countsMap['pooja-vidhanam'] || countsMap['pooja'] || 0;
      countsMap['pooja-vidhanam'] = countsMap['pooja-vidhanam'] || countsMap['pooja'] || 0;
      countsMap['stotras'] = countsMap['divine-stotras'] || countsMap['stotras'] || 0;
      countsMap['divine-stotras'] = countsMap['divine-stotras'] || countsMap['stotras'] || 0;
      countsMap['slokas'] = countsMap['daily-slokas'] || countsMap['slokas'] || 0;
      countsMap['daily-slokas'] = countsMap['daily-slokas'] || countsMap['slokas'] || 0;
      countsMap['bhajans'] = countsMap['bhajans-songs'] || countsMap['bhajans'] || countsMap['songs'] || 0;
      countsMap['songs'] = countsMap['bhajans'];
      countsMap['bhajans-songs'] = countsMap['bhajans'];
      countsMap['darshan'] = countsMap['temple-darshan'] || countsMap['darshan'] || 0;
      countsMap['temple-darshan'] = countsMap['darshan'];
      countsMap['live-streams'] = countsMap['darshan'];
      countsMap['festivals'] = countsMap['festivals'] || 0;
      countsMap['temples'] = countsMap['sacred-temples'] || countsMap['temples'] || 0;
      countsMap['sacred-temples'] = countsMap['temples'];
      countsMap['annadanam'] = countsMap['associated-sevas'] || countsMap['annadanam'] || 0;
      countsMap['associated-sevas'] = countsMap['annadanam'];
      countsMap['sevas'] = countsMap['annadanam'];
      countsMap['donations'] = countsMap['annadanam'];

      for (const s of allItems) {
        const k = (s.serviceId || s.id || '').toLowerCase();
        s.subcategoriesCount = countsMap[k] ?? 0;
        // Apply custom uploaded artwork from content_categories table if available
        if (rootArtworkMap[k]) {
          s.artwork = rootArtworkMap[k];
          s.image = rootArtworkMap[k];
        }
        // Fix missing art-darshan-trans.png filename to existing art-live-trans.png
        if (s.artwork && s.artwork.includes('art-darshan-trans.png')) {
          s.artwork = '/images/categories/art-live-trans.png';
        }
        if (!s.artwork) {
          if (k === 'darshan' || k === 'temple-darshan') s.artwork = '/images/categories/art-live-trans.png';
          else if (k === 'annadanam' || k === 'associated-sevas') s.artwork = '/images/categories/art-donations-trans.png';
        }
        s.image = s.artwork;
      }
    } catch (e) {
      console.warn('[Admin] Failed to compute subcategoriesCount:', e);
    }

    // Server-side filtering: status ('all' | 'active' | 'coming_soon' | 'inactive')
    let filtered = allItems;
    if (status && status !== 'all') {
      if (status === 'active') {
        filtered = filtered.filter(item => (item.status === 'active' || (!item.status && item.isActive !== false)));
      } else if (status === 'coming_soon') {
        filtered = filtered.filter(item => item.status === 'coming_soon');
      } else if (status === 'inactive') {
        filtered = filtered.filter(item => (item.status === 'inactive' || (!item.status && item.isActive === false)));
      }
    }

    // Server-side searching: search by title, sub, serviceId, url
    if (search && search.trim() !== '') {
      const q = search.trim().toLowerCase();
      filtered = filtered.filter(item => {
        const matchTitle = item.title?.toLowerCase().includes(q);
        const matchSub = item.sub?.toLowerCase().includes(q);
        const matchId = (item.serviceId || item.id)?.toLowerCase().includes(q);
        const matchUrl = item.url?.toLowerCase().includes(q);
        return matchTitle || matchSub || matchId || matchUrl;
      });
    }

    const totalCount = filtered.length;

    // Server-side pagination
    const pageNum = page ? Math.max(1, parseInt(page, 10) || 1) : 1;
    const limitNum = limit ? Math.max(1, parseInt(limit, 10) || 10) : (page ? 10 : (totalCount || 10));
    const totalPages = Math.ceil(totalCount / limitNum) || 1;

    let pagedData = filtered;
    if (page || limit) {
      const startIndex = (pageNum - 1) * limitNum;
      pagedData = filtered.slice(startIndex, startIndex + limitNum);
    }

    pagedData.forEach(item => {
      delete item.icon;
    });

    return {
      success: true,
      total: totalCount,
      data: pagedData,
      meta: {
        page: pageNum,
        limit: limitNum,
        totalRecords: totalCount,
        totalPages: totalPages
      }
    };
  }

  @Get('category-services/:id')
  async getCategoryServiceById(@Param('id') id: string) {
    const res = await this.getCategoryServices();
    const service = res.data.find((s: any) => s.id === id || s.serviceId === id);
    if (!service) {
      return { success: false, statusCode: 404, message: 'Devotional service not found.' };
    }
    delete service.icon;
    return { success: true, data: service };
  }

  @Post('category-services')
  async createCategoryService(@Body() body: any) {
    if (!body.title || !body.title.trim()) {
      throw new HttpException({ success: false, statusCode: 400, message: 'Service title is required.' }, HttpStatus.BAD_REQUEST);
    }

    const serviceId = (body.serviceId || body.id || body.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')).trim();

    const setting = await this.prisma.appSetting.findUnique({ where: { key: 'category_services' } });
    let services: any[] = [];
    if (setting && setting.value) {
      try { services = JSON.parse(setting.value); } catch { }
    } else {
      services = (await this.getCategoryServices()).data;
    }

    if (services.some(s => s.id === serviceId || s.serviceId === serviceId)) {
      throw new HttpException({ success: false, statusCode: 409, message: `Service with ID "${serviceId}" already exists.` }, HttpStatus.CONFLICT);
    }

    let finalArtwork = body.artwork?.trim() || '';
    if (finalArtwork.startsWith('data:image/')) {
      finalArtwork = this.saveBase64Image(finalArtwork, 'service');
    }

    const statusVal = body.status || (body.isActive !== false ? 'active' : 'inactive');
    const newService: any = {
      id: serviceId,
      serviceId: serviceId,
      title: body.title.trim(),
      sub: body.sub?.trim() || '',
      url: body.url?.trim() || `/${serviceId}`,
      artwork: finalArtwork,
      displayOrder: parseInt(body.displayOrder, 10) || (services.length + 1),
      status: statusVal,
      isActive: statusVal === 'active'
    };
    delete newService.icon;
    services.push(newService);

    await this.prisma.appSetting.upsert({
      where: { key: 'category_services' },
      update: { value: JSON.stringify(services) },
      create: { key: 'category_services', value: JSON.stringify(services), description: 'Devotional Services Directory' }
    });

    // Also sync dedicated category_services table in MySQL
    try {
      if ((this.prisma as any).categoryService) {
        await (this.prisma as any).categoryService.upsert({
          where: { serviceId },
          update: {
            title: newService.title,
            sub: newService.sub,
            url: newService.url,
            artwork: newService.artwork,
            image: newService.artwork,
            displayOrder: newService.displayOrder,
            isActive: newService.isActive
          },
          create: {
            serviceId,
            title: newService.title,
            sub: newService.sub,
            url: newService.url,
            artwork: newService.artwork,
            image: newService.artwork,
            displayOrder: newService.displayOrder,
            isActive: newService.isActive
          }
        });
      }
    } catch {}

    await this.syncCategoryServicesToContentCategories();

    return {
      success: true,
      message: 'Devotional service created successfully.',
      data: newService
    };
  }

  @Put('category-services/:id')
  async updateCategoryService(@Param('id') id: string, @Body() body: any) {
    const setting = await this.prisma.appSetting.findUnique({ where: { key: 'category_services' } });
    let services: any[] = [];
    if (setting && setting.value) {
      try { services = JSON.parse(setting.value); } catch { }
    } else {
      services = (await this.getCategoryServices()).data;
    }

    const index = services.findIndex(s => s.id === id || s.serviceId === id);
    if (index === -1) {
      throw new HttpException({ success: false, statusCode: 404, message: 'Devotional service not found.' }, HttpStatus.NOT_FOUND);
    }

    if (body.title) services[index].title = body.title.trim();
    if (body.sub !== undefined) services[index].sub = body.sub.trim();
    if (body.url) services[index].url = body.url.trim();
    delete services[index].icon;
    if (body.artwork !== undefined) {
      let finalArt = body.artwork.trim();
      if (finalArt.startsWith('data:image/')) {
        finalArt = this.saveBase64Image(finalArt, 'service');
      }
      services[index].artwork = finalArt;
    }
    if (body.displayOrder !== undefined) services[index].displayOrder = parseInt(body.displayOrder, 10);
    if (body.status !== undefined) {
      services[index].status = body.status;
      services[index].isActive = body.status === 'active';
    } else if (body.isActive !== undefined) {
      services[index].isActive = Boolean(body.isActive);
      services[index].status = body.isActive ? 'active' : 'inactive';
    }

    await this.prisma.appSetting.upsert({
      where: { key: 'category_services' },
      update: { value: JSON.stringify(services) },
      create: { key: 'category_services', value: JSON.stringify(services), description: 'Devotional Services Directory' }
    });

    // Also sync dedicated category_services table in MySQL
    try {
      if ((this.prisma as any).categoryService) {
        await (this.prisma as any).categoryService.upsert({
          where: { serviceId },
          update: {
            title: newService.title,
            sub: newService.sub,
            url: newService.url,
            artwork: newService.artwork,
            image: newService.artwork,
            displayOrder: newService.displayOrder,
            isActive: newService.isActive
          },
          create: {
            serviceId,
            title: newService.title,
            sub: newService.sub,
            url: newService.url,
            artwork: newService.artwork,
            image: newService.artwork,
            displayOrder: newService.displayOrder,
            isActive: newService.isActive
          }
        });
      }
    } catch {}

    // Also sync dedicated category_services table in MySQL
    try {
      if ((this.prisma as any).categoryService) {
        await (this.prisma as any).categoryService.updateMany({
          where: { serviceId: id },
          data: {
            title: body.title ? body.title.trim() : undefined,
            sub: body.sub !== undefined ? body.sub.trim() : undefined,
            url: body.url ? body.url.trim() : undefined,
            artwork: services[index].artwork,
            image: services[index].artwork,
            displayOrder: services[index].displayOrder,
            isActive: services[index].isActive
          }
        });
      }
    } catch { }

    // Also sync content_categories table in MySQL
    try {
      const aliasSlugs = [id, id === 'darshan' ? 'temple-darshan' : id === 'pooja' ? 'pooja-vidhanam' : id === 'stotras' ? 'divine-stotras' : id === 'slokas' ? 'daily-slokas' : id === 'bhajans' ? 'bhajans-songs' : id === 'temples' ? 'sacred-temples' : id === 'annadanam' ? 'associated-sevas' : id];
      await this.prisma.contentCategory.updateMany({
        where: { slug: { in: aliasSlugs } },
        data: {
          artwork: services[index].artwork,
          image: services[index].artwork
        }
      });
    } catch { }

    return {
      success: true,
      message: 'Devotional service updated successfully.',
      data: services[index]
    };
  }

  @Post('category-services/:id/image')
  async uploadCategoryServiceImage(@Param('id') id: string, @Body() body: { image: string }) {
    if (!body || !body.image) throw new BadRequestException('Image payload required');
    let finalUrl = body.image.trim();
    if (finalUrl.startsWith('data:image/')) {
      finalUrl = this.saveBase64Image(finalUrl, 'service');
    }
    const setting = await this.prisma.appSetting.findUnique({ where: { key: 'category_services' } });
    let services: any[] = [];
    if (setting && setting.value) {
      try { services = JSON.parse(setting.value); } catch { }
    } else {
      services = (await this.getCategoryServices()).data;
    }
    const idx = services.findIndex(s => s.id === id || s.serviceId === id);
    if (idx !== -1) {
      services[idx].artwork = finalUrl;
      await this.prisma.appSetting.update({
        where: { key: 'category_services' },
        data: { value: JSON.stringify(services) }
      });

      // Also sync dedicated category_services table in MySQL
      try {
        if ((this.prisma as any).categoryService) {
          await (this.prisma as any).categoryService.updateMany({
            where: { serviceId: id },
            data: { artwork: finalUrl, image: finalUrl }
          });
        }
      } catch { }

      // Also sync content_categories table in MySQL
      try {
        const aliasSlugs = [id, id === 'darshan' ? 'temple-darshan' : id === 'pooja' ? 'pooja-vidhanam' : id === 'stotras' ? 'divine-stotras' : id === 'slokas' ? 'daily-slokas' : id === 'bhajans' ? 'bhajans-songs' : id === 'temples' ? 'sacred-temples' : id === 'annadanam' ? 'associated-sevas' : id];
        await this.prisma.contentCategory.updateMany({
          where: { slug: { in: aliasSlugs } },
          data: { artwork: finalUrl, image: finalUrl }
        });
      } catch { }

      return { success: true, artwork: finalUrl, service: services[idx] };
    }
    return { success: false, message: 'Devotional service not found' };
  }

  @Delete('category-services/:id')
  async deleteCategoryService(@Param('id') id: string) {
    const setting = await this.prisma.appSetting.findUnique({ where: { key: 'category_services' } });
    let services: any[] = [];
    if (setting && setting.value) {
      try { services = JSON.parse(setting.value); } catch { }
    } else {
      services = (await this.getCategoryServices()).data;
    }

    const initialLength = services.length;
    services = services.filter(s => s.id !== id && s.serviceId !== id);

    if (services.length === initialLength) {
      return { success: false, statusCode: 404, message: 'Devotional service not found.' };
    }

    await this.prisma.appSetting.upsert({
      where: { key: 'category_services' },
      update: { value: JSON.stringify(services) },
      create: { key: 'category_services', value: JSON.stringify(services), description: 'Devotional Services Directory' }
    });

    // Also sync dedicated category_services table in MySQL
    try {
      if ((this.prisma as any).categoryService) {
        await (this.prisma as any).categoryService.upsert({
          where: { serviceId },
          update: {
            title: newService.title,
            sub: newService.sub,
            url: newService.url,
            artwork: newService.artwork,
            image: newService.artwork,
            displayOrder: newService.displayOrder,
            isActive: newService.isActive
          },
          create: {
            serviceId,
            title: newService.title,
            sub: newService.sub,
            url: newService.url,
            artwork: newService.artwork,
            image: newService.artwork,
            displayOrder: newService.displayOrder,
            isActive: newService.isActive
          }
        });
      }
    } catch {}

    // Also soft-delete / archive in content_categories if it exists
    try {
      await this.prisma.contentCategory.updateMany({
        where: { slug: id, parentId: null },
        data: { isArchived: true }
      });
    } catch (_) { }

    return {
      success: true,
      message: 'Devotional service deleted successfully.'
    };
  }

  // =========================================================
  // GODS & GODDESSES (DEITIES) MANAGEMENT (CRUD for Admin Console)
  // =========================================================

  private deityTypeColumnEnsured = false;
  private deityServicesTableEnsured = false;

  private async ensureDeityTypeColumn() {
    if (this.deityTypeColumnEnsured) return;
    try {
      await this.prisma.$executeRawUnsafe(
        'ALTER TABLE `deities` ADD COLUMN `deity_type` VARCHAR(80) NULL',
      );
    } catch (_) {
      // Column already exists or table handled elsewhere
    }
    this.deityTypeColumnEnsured = true;
  }

  private async ensureDeityServicesTable() {
    if (this.deityServicesTableEnsured) return;
    try {
      await this.prisma.$executeRawUnsafe(
        'CREATE TABLE IF NOT EXISTS `deity_devotional_services` (' +
        '`id` INT NOT NULL AUTO_INCREMENT, ' +
        '`deity_id` INT NOT NULL, ' +
        '`service_id` VARCHAR(120) NOT NULL, ' +
        '`created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, ' +
        'PRIMARY KEY (`id`), ' +
        'UNIQUE KEY `uniq_deity_service` (`deity_id`, `service_id`), ' +
        'KEY `idx_dds_service_id` (`service_id`)' +
        ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
      );
    } catch (_) { }
    this.deityServicesTableEnsured = true;
  }

  private async getDeityServicesMap(): Promise<Record<number, string[]>> {
    const map: Record<number, string[]> = {};
    try {
      await this.ensureDeityServicesTable();
      const rows: any[] = await this.prisma.$queryRawUnsafe(
        'SELECT `deity_id`, `service_id` FROM `deity_devotional_services` ORDER BY `id` ASC',
      );
      if (Array.isArray(rows)) {
        for (const r of rows) {
          const dId = Number(r.deity_id);
          const sId = String(r.service_id || '').trim();
          if (!dId || !sId) continue;
          if (!map[dId]) map[dId] = [];
          if (!map[dId].includes(sId)) map[dId].push(sId);
        }
      }
    } catch (_) { }
    return map;
  }

  private async saveDeityServices(deityId: number, serviceIds: any): Promise<string[]> {
    const normalized = Array.isArray(serviceIds)
      ? Array.from(
        new Set(
          serviceIds
            .map((s) => String(s || '').trim().toLowerCase())
            .filter(Boolean),
        ),
      )
      : [];
    try {
      await this.ensureDeityServicesTable();
      await this.prisma.$executeRawUnsafe(
        'DELETE FROM `deity_devotional_services` WHERE `deity_id` = ?',
        deityId,
      );
      for (const sId of normalized) {
        await this.prisma.$executeRawUnsafe(
          'INSERT IGNORE INTO `deity_devotional_services` (`deity_id`, `service_id`) VALUES (?, ?)',
          deityId,
          sId,
        );
      }
    } catch (err) {
      console.warn('[Admin] saveDeityServices error:', err);
    }
    return normalized;
  }

  @Get('deities/:id')
  async getDeityById(@Param('id') id: string, @Query('lang') lang?: string) {
    const targetLang = (lang || '').toLowerCase().trim();
    try {
      const rows: any[] = await this.prisma.$queryRawUnsafe(
        'SELECT * FROM `deities` WHERE (`slug` = ? OR `id` = ?) LIMIT 1',
        id,
        id,
      );
      if (Array.isArray(rows) && rows.length > 0) {
        const d = rows[0];
        const servicesMap = await this.getDeityServicesMap();
        let localizedName = d.name;
        if (targetLang === 'te' && d.telugu_name) localizedName = d.telugu_name;
        else if (targetLang === 'ta' && d.tamil_name) localizedName = d.tamil_name;
        else if (targetLang === 'kn' && d.kannada_name) localizedName = d.kannada_name;
        else if (targetLang === 'hi' && d.hindi_name) localizedName = d.hindi_name;

        return {
          success: true,
          data: {
            id: d.slug || String(d.id),
            rawId: d.id,
            slug: d.slug || String(d.id),
            name: localizedName,
            englishName: d.name,
            teluguName: d.telugu_name || '',
            tamilName: d.tamil_name || '',
            kannadaName: d.kannada_name || '',
            hindiName: d.hindi_name || '',
            description: d.description || '',
            category: d.category || '',
            deityType: d.deity_type || '',
            devotionalServices: servicesMap[Number(d.id)] || [],
            linkedCategoryIds: servicesMap[Number(d.id)] || [],
            imageUrl: d.image_url || '',
            isFeatured: Boolean(d.is_featured),
            displayOrder: d.order_index ?? 0,
            isActive: Boolean(d.is_active),
          },
        };
      }
    } catch (err) {
      console.warn('[Admin] getDeityById error:', err);
    }
    return { success: false, data: null };
  }

  @Get('deities')
  async getDeities(
    @Query('lang') lang?: string,
    @Query('search') search?: string,
    @Query('category') category?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const targetLang = (lang || '').toLowerCase().trim();
    const searchQ = (search || '').toLowerCase().trim();
    const catFilter = (category || '').trim();
    const pageNum = Math.max(1, parseInt(page || '1', 10) || 1);
    const limitNum = Math.max(1, parseInt(limit || '0', 10) || 0);

    // 1. Dedicated MySQL `deities` table
    try {
      const dbDeities: any[] = await this.prisma.$queryRawUnsafe(
        'SELECT * FROM `deities` WHERE `is_active` = 1 ORDER BY `order_index` ASC, `id` ASC'
      );
      if (Array.isArray(dbDeities) && dbDeities.length > 0) {
        const servicesMap = await this.getDeityServicesMap();
        const categories = Array.from(
          new Set(
            dbDeities
              .map((d: any) => (d.category || '').trim())
              .filter((c: string) => Boolean(c)),
          ),
        );
        const deityTypes = Array.from(
          new Set(
            dbDeities
              .map((d: any) => (d.deity_type || '').trim())
              .filter((t: string) => Boolean(t)),
          ),
        );

        let mapped = dbDeities.map((d: any) => {
          let localizedName = d.name;
          if (targetLang === 'te' && d.telugu_name) localizedName = d.telugu_name;
          else if (targetLang === 'ta' && d.tamil_name) localizedName = d.tamil_name;
          else if (targetLang === 'kn' && d.kannada_name) localizedName = d.kannada_name;
          else if (targetLang === 'hi' && d.hindi_name) localizedName = d.hindi_name;

          return {
            id: d.slug || String(d.id),
            slug: d.slug || String(d.id),
            name: localizedName,
            englishName: d.name,
            teluguName: d.telugu_name || '',
            tamilName: d.tamil_name || '',
            kannadaName: d.kannada_name || '',
            hindiName: d.hindi_name || '',
            description: d.description || '',
            category: d.category || '',
            deityType: d.deity_type || '',
            devotionalServices: servicesMap[Number(d.id)] || [],
            linkedCategoryIds: servicesMap[Number(d.id)] || [],
            imageUrl: d.image_url || '',
            image: d.image_url || '',
            isFeatured: Boolean(d.is_featured),
            displayOrder: d.order_index ?? 0,
            isActive: Boolean(d.is_active),
          };
        });

        if (catFilter && catFilter !== 'ALL') {
          mapped = mapped.filter((d) => (d.category || '').toLowerCase() === catFilter.toLowerCase());
          mapped = mapped.filter((d: any) => (d.category || '').toLowerCase() === catFilter.toLowerCase());
        }
        if (searchQ) {
          mapped = mapped.filter((d) =>
            (d.name || '').toLowerCase().includes(searchQ) ||
            (d.englishName || '').toLowerCase().includes(searchQ) ||
            (d.description || '').toLowerCase().includes(searchQ) ||
            (d.slug || '').toLowerCase().includes(searchQ)
          );
        }

        const total = mapped.length;
        const totalPages = limitNum > 0 ? Math.max(1, Math.ceil(total / limitNum)) : 1;
        const paginated = limitNum > 0
          ? mapped.slice((pageNum - 1) * limitNum, pageNum * limitNum)
          : mapped;

        return {
          success: true,
          total,
          page: pageNum,
          limit: limitNum || total,
          totalPages,
          categories,
          deityTypes,
          data: paginated,
        };
      }
    } catch (err) {
      console.warn('[Admin] Direct deities table query notice:', err);
    }

    // 2. MySQL app_settings table (key: 'deities')
    try {
      const setting = await this.prisma.appSetting.findUnique({
        where: { key: 'deities' }
      });
      if (setting && setting.value) {
        const deities = JSON.parse(setting.value);
        if (Array.isArray(deities) && deities.length > 0) {
          const mapped = deities.map((deity: any) => {
            const trans = deity.translations || {};
            const loc = (targetLang && trans[targetLang]) ? trans[targetLang] : null;
            return {
              ...deity,
              name: loc?.name || deity.name,
              alternateName: loc && loc.alternateName !== undefined ? loc.alternateName : deity.alternateName,
              vahana: loc && loc.vahana !== undefined ? loc.vahana : deity.vahana,
              moolaMantra: loc && loc.moolaMantra !== undefined ? loc.moolaMantra : deity.moolaMantra,
              primaryTemple: loc && loc.primaryTemple !== undefined ? loc.primaryTemple : deity.primaryTemple,
              description: loc && loc.description !== undefined ? loc.description : deity.description,
              translations: trans
            };
          });
          return {
            success: true,
            total: mapped.length,
            data: mapped,
          };
        }
      }
    } catch { }

    // Strictly return empty list - ZERO mock/fallback
    return {
      success: true,
      total: 0,
      data: [],
    };
  }

  @Post('deities')
  async createDeity(@Body() body: any) {
    if (!body.name || !body.name.trim()) {
      return { success: false, statusCode: 400, message: 'Deity name is required.' };
    }

    const slug = (body.slug || body.id || body.name)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

    let finalImageUrl = body.imageUrl?.trim() || '';
    if (finalImageUrl.startsWith('data:image/')) {
      finalImageUrl = this.saveBase64Image(finalImageUrl, 'deity');
    }

    const categoryVal = (body.category || '').trim();
    const deityTypeVal = (body.deityType || '').trim();
    const orderIdx = parseInt(body.displayOrder, 10) || 1;
    const isActiveVal = body.isActive !== undefined ? (body.isActive ? 1 : 0) : 1;

    try {
      await this.ensureDeityTypeColumn();
      await this.prisma.$executeRawUnsafe(
        'INSERT INTO `deities` (`slug`, `name`, `telugu_name`, `tamil_name`, `kannada_name`, `hindi_name`, `description`, `category`, `deity_type`, `image_url`, `order_index`, `is_active`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        slug,
        body.englishName?.trim() || body.name.trim(),
        body.teluguName?.trim() || '',
        body.tamilName?.trim() || '',
        body.kannadaName?.trim() || '',
        body.hindiName?.trim() || '',
        body.description?.trim() || '',
        categoryVal,
        '',
        deityTypeVal,
        finalImageUrl,
        orderIdx,
        isActiveVal,
      );
      const insertedRows: any[] = await this.prisma.$queryRawUnsafe(
        'SELECT `id` FROM `deities` WHERE `slug` = ? LIMIT 1',
        slug,
      );
      const insertedId = insertedRows?.[0]?.id ? Number(insertedRows[0].id) : 0;
      const savedServices = insertedId
        ? await this.saveDeityServices(insertedId, body.devotionalServices ?? body.linkedCategoryIds)
        : [];
      return {
        success: true,
        message: 'Deity created successfully.',
        data: {
          id: slug,
          slug,
          name: body.name.trim(),
          category: categoryVal,
          deityType: deityTypeVal,
          devotionalServices: savedServices,
          linkedCategoryIds: savedServices,
          description: body.description?.trim() || '',
          imageUrl: finalImageUrl,
          displayOrder: orderIdx,
          isActive: Boolean(isActiveVal),
        },
      };
    } catch (dbErr) {
      console.warn('[Admin] createDeity direct table insert fallback:', dbErr);
    }

    const deityId = (body.id || 'DEITY_' + body.name)
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');

    const setting = await this.prisma.appSetting.findUnique({ where: { key: 'deities' } });
    let deities: any[] = [];
    if (setting && setting.value) {
      try { deities = JSON.parse(setting.value); } catch { }
    }

    if (deities.some(d => d.id === deityId)) {
      return { success: false, statusCode: 409, message: `Deity with ID "${deityId}" already exists.` };
    }

    const newDeity = {
      id: deityId,
      name: body.name.trim(),
      alternateName: body.alternateName?.trim() || '',
      category: categoryVal,
      vahana: body.vahana?.trim() || '',
      moolaMantra: body.moolaMantra?.trim() || '',
      primaryTemple: body.primaryTemple?.trim() || '',
      description: body.description?.trim() || '',
      imageUrl: finalImageUrl,
      displayOrder: parseInt(body.displayOrder, 10) || (deities.length + 1),
      isActive: body.isActive !== undefined ? Boolean(body.isActive) : true,
      translations: body.translations || {}
    };
    deities.push(newDeity);

    await this.prisma.appSetting.upsert({
      where: { key: 'deities' },
      update: { value: JSON.stringify(deities) },
      create: { key: 'deities', value: JSON.stringify(deities), description: 'Gods and Goddesses directory' }
    });

    return {
      success: true,
      message: 'Deity created successfully.',
      data: newDeity
    };
  }

  @Put('deities/:id')
  async updateDeity(
    @Param('id') id: string,
    @Body() body: any
  ) {
    try {
      const rows: any[] = await this.prisma.$queryRawUnsafe(
        'SELECT * FROM `deities` WHERE (`slug` = ? OR `id` = ?) LIMIT 1',
        id,
        id,
      );
      if (Array.isArray(rows) && rows.length > 0) {
        const existing = rows[0];
        let finalImg = body.imageUrl !== undefined ? body.imageUrl.trim() : existing.image_url;
        if (finalImg && finalImg.startsWith('data:image/')) {
          finalImg = this.saveBase64Image(finalImg, 'deity');
        }
        const nextName = body.englishName?.trim() || body.name?.trim() || existing.name;
        const nextCategory = body.category !== undefined ? String(body.category).trim() : existing.category;
        const nextDeityType = body.deityType !== undefined ? String(body.deityType).trim() : (existing.deity_type || '');
        const nextDesc = body.description !== undefined ? body.description.trim() : existing.description;
        const nextOrder = body.displayOrder !== undefined ? parseInt(body.displayOrder, 10) : existing.order_index;
        const nextActive = body.isActive !== undefined ? (body.isActive ? 1 : 0) : existing.is_active;

        await this.ensureDeityTypeColumn();
        await this.prisma.$executeRawUnsafe(
          'UPDATE `deities` SET `name` = ?, `telugu_name` = ?, `tamil_name` = ?, `kannada_name` = ?, `hindi_name` = ?, `category` = ?, `deity_type` = ?, `description` = ?, `image_url` = ?, `order_index` = ?, `is_active` = ? WHERE `id` = ?',
          nextName,
          body.teluguName !== undefined ? body.teluguName.trim() : (existing.telugu_name || ''),
          body.tamilName !== undefined ? body.tamilName.trim() : (existing.tamil_name || ''),
          body.kannadaName !== undefined ? body.kannadaName.trim() : (existing.kannada_name || ''),
          body.hindiName !== undefined ? body.hindiName.trim() : (existing.hindi_name || ''),
          nextCategory,
          nextDeityType,
          nextDesc,
          finalImg,
          nextOrder,
          nextActive,
          existing.id,
        );

        let savedServices: string[] | undefined;
        const incomingServices = body.devotionalServices ?? body.linkedCategoryIds;
        if (Array.isArray(incomingServices)) {
          savedServices = await this.saveDeityServices(Number(existing.id), incomingServices);
        } else {
          const servicesMap = await this.getDeityServicesMap();
          savedServices = servicesMap[Number(existing.id)] || [];
        }

        return {
          success: true,
          message: 'Deity updated successfully.',
          data: {
            id: existing.slug || String(existing.id),
            slug: existing.slug || String(existing.id),
            name: nextName,
            category: nextCategory,
            deityType: nextDeityType,
            devotionalServices: savedServices,
            linkedCategoryIds: savedServices,
            description: nextDesc,
            imageUrl: finalImg,
            displayOrder: nextOrder,
            isActive: Boolean(nextActive),
          },
        };
      }
    } catch (dbErr) {
      console.warn('[Admin] updateDeity direct table fallback:', dbErr);
    }

    const setting = await this.prisma.appSetting.findUnique({ where: { key: 'deities' } });
    let deities: any[] = [];
    if (setting && setting.value) {
      try { deities = JSON.parse(setting.value); } catch { }
    }

    const index = deities.findIndex(d => d.id === id);
    if (index === -1) {
      return { success: false, statusCode: 404, message: 'Deity not found.' };
    }

    if (body.name) deities[index].name = body.name.trim();
    if (body.alternateName !== undefined) deities[index].alternateName = body.alternateName.trim();
    if (body.category !== undefined) deities[index].category = body.category;
    if (body.vahana !== undefined) deities[index].vahana = body.vahana.trim();
    if (body.moolaMantra !== undefined) deities[index].moolaMantra = body.moolaMantra.trim();
    if (body.primaryTemple !== undefined) deities[index].primaryTemple = body.primaryTemple.trim();
    if (body.description !== undefined) deities[index].description = body.description.trim();
    if (body.translations !== undefined) deities[index].translations = body.translations;
    if (body.imageUrl !== undefined) {
      let finalImg = body.imageUrl.trim();
      if (finalImg.startsWith('data:image/')) {
        finalImg = this.saveBase64Image(finalImg, 'deity');
      }
      deities[index].imageUrl = finalImg;
    }
    if (body.displayOrder !== undefined) deities[index].displayOrder = parseInt(body.displayOrder, 10);
    if (body.isActive !== undefined) deities[index].isActive = Boolean(body.isActive);

    await this.prisma.appSetting.update({
      where: { key: 'deities' },
      data: { value: JSON.stringify(deities) }
    });

    return {
      success: true,
      message: 'Deity updated successfully.',
      data: deities[index]
    };
  }

  @Delete('deities/:id')
  async deleteDeity(@Param('id') id: string) {
    try {
      const affected = await this.prisma.$executeRawUnsafe(
        'DELETE FROM `deities` WHERE `slug` = ? OR `id` = ?',
        id,
        id,
      );
      if (affected > 0) {
        return {
          success: true,
          message: 'Deity deleted successfully.',
        };
      }
    } catch (dbErr) {
      console.warn('[Admin] deleteDeity direct table fallback:', dbErr);
    }

    const setting = await this.prisma.appSetting.findUnique({ where: { key: 'deities' } });
    let deities: any[] = [];
    if (setting && setting.value) {
      try { deities = JSON.parse(setting.value); } catch { }
    }

    const initialLength = deities.length;
    deities = deities.filter(d => d.id !== id);

    if (deities.length === initialLength) {
      return { success: false, statusCode: 404, message: 'Deity not found.' };
    }

    await this.prisma.appSetting.update({
      where: { key: 'deities' },
      data: { value: JSON.stringify(deities) }
    });

    return {
      success: true,
      message: 'Deity deleted successfully.'
    };
  }

  // 14. Support Tickets Management
  @Get('tickets')
  async getTickets(
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page = '1',
    @Query('limit') limit = '20'
  ) {
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const take = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const skip = (pageNum - 1) * take;

    try {
      let whereClause = '1=1';
      const params: any[] = [];

      if (status && status !== 'ALL') {
        whereClause += ' AND status = ?';
        params.push(status);
      }

      if (search && search.trim()) {
        whereClause += ' AND (ticket_number LIKE ? OR user_name LIKE ? OR user_email LIKE ? OR user_phone LIKE ? OR subject LIKE ? OR message LIKE ?)';
        const s = `%${search.trim()}%`;
        params.push(s, s, s, s, s, s);
      }

      const countQuery = `SELECT COUNT(*) as total FROM support_tickets WHERE ${whereClause}`;
      const totalResult: any = await this.prisma.$queryRawUnsafe(countQuery, ...params);
      const total = Number(totalResult[0]?.total || 0);

      const dataQuery = `
        SELECT * FROM support_tickets 
        WHERE ${whereClause} 
        ORDER BY 
          CASE 
            WHEN status = 'OPEN' THEN 1 
            WHEN status = 'IN_PROGRESS' THEN 2 
            ELSE 3 
          END, 
          created_at DESC 
        LIMIT ${take} OFFSET ${skip}
      `;
      const tickets: any = await this.prisma.$queryRawUnsafe(dataQuery, ...params);

      const statsResult: any = await this.prisma.$queryRawUnsafe(`
        SELECT 
          COUNT(*) as total,
          SUM(CASE WHEN status = 'OPEN' THEN 1 ELSE 0 END) as open_count,
          SUM(CASE WHEN status = 'IN_PROGRESS' THEN 1 ELSE 0 END) as in_progress_count,
          SUM(CASE WHEN status = 'RESOLVED' THEN 1 ELSE 0 END) as resolved_count,
          SUM(CASE WHEN status = 'CLOSED' THEN 1 ELSE 0 END) as closed_count
        FROM support_tickets
      `);

      const stats = {
        total: Number(statsResult[0]?.total || 0),
        open: Number(statsResult[0]?.open_count || 0),
        inProgress: Number(statsResult[0]?.in_progress_count || 0),
        resolved: Number(statsResult[0]?.resolved_count || 0),
        closed: Number(statsResult[0]?.closed_count || 0),
      };

      return {
        success: true,
        data: tickets,
        stats,
        meta: {
          page: pageNum,
          limit: take,
          totalRecords: total,
          totalPages: Math.ceil(total / take) || 1
        }
      };
    } catch {
      return {
        success: true,
        data: [],
        stats: { total: 0, open: 0, inProgress: 0, resolved: 0, closed: 0 },
        meta: { page: pageNum, limit: take, totalRecords: 0, totalPages: 1 }
      };
    }
  }

  @Post('tickets')
  async createTicket(@Body() body: {
    userName: string;
    userEmail?: string;
    userPhone?: string;
    userRole?: string;
    subject: string;
    category?: string;
    priority?: string;
    message: string;
    userId?: number;
  }) {
    if (!body.userName || !body.subject || !body.message) {
      throw new BadRequestException('User name, subject, and message are required.');
    }

    const ticketNumber = `TCK-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;

    await this.prisma.$executeRawUnsafe(
      `INSERT INTO support_tickets 
       (ticket_number, user_id, user_name, user_email, user_phone, user_role, subject, category, priority, message, status) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN')`,
      ticketNumber,
      body.userId || null,
      body.userName.trim(),
      body.userEmail?.trim() || null,
      body.userPhone?.trim() || null,
      body.userRole || 'DEVOTEE',
      body.subject.trim(),
      body.category || 'GENERAL',
      body.priority || 'MEDIUM',
      body.message.trim()
    );

    return {
      success: true,
      message: 'Support ticket registered successfully.',
      ticketNumber
    };
  }

  @Put('tickets/:id')
  async updateTicketStatus(
    @Param('id') id: string,
    @Body() body: { status?: string; adminResponse?: string; priority?: string }
  ) {
    const ticketId = parseInt(id, 10);
    if (!ticketId) throw new BadRequestException('Invalid ticket ID');

    const updates: string[] = [];
    const params: any[] = [];

    if (body.status) {
      updates.push('status = ?');
      params.push(body.status.toUpperCase());
      if (body.status.toUpperCase() === 'RESOLVED') {
        updates.push('resolved_at = NOW(3)');
      }
    }

    if (body.adminResponse !== undefined) {
      updates.push('admin_response = ?');
      params.push(body.adminResponse);
    }

    if (body.priority) {
      updates.push('priority = ?');
      params.push(body.priority.toUpperCase());
    }

    if (updates.length === 0) {
      return { success: true, message: 'No updates provided' };
    }

    params.push(ticketId);
    await this.prisma.$executeRawUnsafe(
      `UPDATE support_tickets SET ${updates.join(', ')} WHERE id = ?`,
      ...params
    );

    await this.prisma.adminAuditLog.create({
      data: {
        action: 'UPDATE_SUPPORT_TICKET',
        targetType: 'SupportTicket',
        targetId: String(ticketId),
        detailsJson: JSON.stringify(body)
      }
    });

    return {
      success: true,
      message: `Ticket #${ticketId} updated successfully.`
    };
  }

  @Delete('tickets/:id')
  async deleteTicket(@Param('id') id: string) {
    const ticketId = parseInt(id, 10);
    if (!ticketId) throw new BadRequestException('Invalid ticket ID');

    await this.prisma.$executeRawUnsafe(
      'DELETE FROM support_tickets WHERE id = ?',
      ticketId
    );

    await this.prisma.adminAuditLog.create({
      data: {
        action: 'DELETE_SUPPORT_TICKET',
        targetType: 'SupportTicket',
        targetId: String(ticketId),
        detailsJson: JSON.stringify({ deletedTicketId: ticketId })
      }
    });

    return {
      success: true,
      message: `Ticket #${ticketId} permanently removed.`
    };
  }

  // 13. Settings, App Logo & Ticker
  @Get('settings/logo')
  async getLogoSetting() {
    const setting = await this.prisma.appSetting.findUnique({
      where: { key: 'app_logo' }
    });

    const rawLogo = setting?.value;
    const logoUrl = rawLogo
      ? (rawLogo.startsWith('http://') || rawLogo.startsWith('https://') || rawLogo.startsWith('data:')
        ? rawLogo
        : `https://backendapis.saranamayyappa.in${rawLogo.startsWith('/') ? '' : '/'}${rawLogo}`)
      : '/images/saranam-ayyappa-official-emblem.jpg';

    return {
      logoUrl,
      updatedAt: setting?.updatedAt || new Date()
    };
  }

  @Post('settings/logo')
  async updateLogoSetting(@Body() body: { logoUrl: string }) {
    if (!body.logoUrl) throw new BadRequestException('logoUrl is required');

    let finalLogoUrl = body.logoUrl.trim();

    // If Base64 image payload uploaded from Admin file input, save to disk immediately
    if (finalLogoUrl.startsWith('data:image/')) {
      finalLogoUrl = this.saveBase64Image(finalLogoUrl, 'logo');
    }

    const updated = await this.prisma.appSetting.upsert({
      where: { key: 'app_logo' },
      update: { value: finalLogoUrl },
      create: { key: 'app_logo', value: finalLogoUrl, description: 'Official Saranam Ayyappa Emblem & Sacred Logo' }
    });

    try {
      await this.prisma.adminAuditLog.create({
        data: {
          action: 'UPDATE_APP_LOGO',
          targetType: 'AppSetting',
          targetId: 'app_logo',
          detailsJson: JSON.stringify({ logoUrl: finalLogoUrl.startsWith('data:') ? 'base64_image_data' : finalLogoUrl })
        }
      });
    } catch { }

    return { success: true, logoUrl: updated.value };
  }

  @Get('settings/ticker')
  async getTicker() {
    try {
      const setting = await this.prisma.appSetting.findUnique({
        where: { key: 'devotional_ticker' }
      });

      return {
        ticker: setting?.value || '',
        updatedAt: setting?.updatedAt || new Date()
      };
    } catch (err: any) {
      console.warn('[Admin] getTicker DB warning:', err?.message || err);
      return {
        ticker: '',
        updatedAt: new Date()
      };
    }
  }

  @Post('settings/ticker')
  async updateTicker(@Body() body: { ticker: string }) {
    await this.prisma.appSetting.upsert({
      where: { key: 'devotional_ticker' },
      update: { value: body.ticker },
      create: { key: 'devotional_ticker', value: body.ticker, description: 'Live mobile devotional announcement ticker' }
    });

    await this.prisma.adminAuditLog.create({
      data: {
        action: 'UPDATE_DEVOTIONAL_TICKER',
        targetType: 'AppSetting',
        targetId: 'devotional_ticker',
        detailsJson: JSON.stringify({ ticker: body.ticker })
      }
    });

    return { success: true, ticker: body.ticker };
  }

  // 14. Push Notifications Management (Dynamic broadcast to Mobile App & Website)
  @Get('notifications')
  async getNotifications() {
    const setting = await this.prisma.appSetting.findUnique({
      where: { key: 'broadcast_notifications' }
    });

    let list = [];
    if (setting && setting.value) {
      try {
        list = JSON.parse(setting.value);
      } catch {
        list = [];
      }
    }

    return {
      success: true,
      data: list,
      count: list.length
    };
  }

  @Post('notifications')
  async createNotification(@Body() body: {
    title: string;
    description: string;
    category?: string;
    destination?: string;
    targetAudience?: string;
  }) {
    if (!body.title || !body.title.trim()) {
      throw new BadRequestException('Notification title is required.');
    }
    if (!body.description || !body.description.trim()) {
      throw new BadRequestException('Notification message/description is required.');
    }

    const setting = await this.prisma.appSetting.findUnique({
      where: { key: 'broadcast_notifications' }
    });

    let currentList: any[] = [];
    if (setting && setting.value) {
      try {
        currentList = JSON.parse(setting.value);
      } catch {
        currentList = [];
      }
    }

    const newNotification = {
      id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      title: body.title.trim(),
      desc: body.description.trim(),
      category: body.category || 'temple',
      destination: body.destination || '/home',
      targetAudience: body.targetAudience || 'ALL',
      time: 'Just now',
      timestamp: new Date().toISOString(),
      read: false,
    };

    // Prepend new broadcast to the beginning of the list
    const updatedList = [newNotification, ...currentList];

    await this.prisma.appSetting.upsert({
      where: { key: 'broadcast_notifications' },
      update: { value: JSON.stringify(updatedList) },
      create: {
        key: 'broadcast_notifications',
        value: JSON.stringify(updatedList),
        description: 'Dynamic user broadcast notifications'
      }
    });

    await this.prisma.adminAuditLog.create({
      data: {
        action: 'SEND_NOTIFICATION',
        targetType: 'Notification',
        targetId: newNotification.id,
        detailsJson: JSON.stringify(newNotification)
      }
    });

    return {
      success: true,
      message: 'Notification dispatched to all users successfully.',
      notification: newNotification
    };
  }

  @Delete('notifications/:id')
  async deleteNotification(@Param('id') id: string) {
    const setting = await this.prisma.appSetting.findUnique({
      where: { key: 'broadcast_notifications' }
    });

    if (!setting || !setting.value) {
      return { success: true, message: 'Notification removed.' };
    }

    let currentList: any[] = [];
    try {
      currentList = JSON.parse(setting.value);
    } catch {
      currentList = [];
    }

    const filtered = currentList.filter(n => n.id !== id);

    await this.prisma.appSetting.update({
      where: { key: 'broadcast_notifications' },
      data: { value: JSON.stringify(filtered) }
    });

    return {
      success: true,
      message: 'Notification deleted successfully.'
    };
  }

  // Google Cloud Translation Advanced (v3) Endpoints
  @Post('translate')
  async translateFields(@Body() body: any) {
    if (!body || !body.fields || Object.keys(body.fields).length === 0) {
      throw new BadRequestException('Fields to translate are required');
    }
    return this.translationService.translateFields({
      module: body.module || 'general',
      sourceLang: body.sourceLang || 'en',
      targetLangs: body.targetLangs || ['te', 'kn', 'ta', 'hi'],
      fields: body.fields,
      htmlFields: body.htmlFields || [],
      recordId: body.recordId
    });
  }

  @Post('translate/save')
  async saveTranslations(@Body() body: {
    module: string;
    recordId?: number | string;
    translations: {
      [langCode: string]: { [field: string]: string };
    };
  }) {
    if (!body || !body.translations) {
      throw new BadRequestException('Translation payload required');
    }

    const { module, recordId, translations } = body;
    let savedCount = 0;

    // Fetch existing languages from DB
    const languages = await this.prisma.language.findMany();
    const langMap = new Map<string, number>();
    for (const l of languages) {
      langMap.set(l.code.toLowerCase(), l.id);
    }

    for (const [langCode, fieldValues] of Object.entries(translations)) {
      const langId = langMap.get(langCode.toLowerCase());
      if (!langId && (module === 'categories' || module === 'festivals' || module === 'panchangam')) {
        continue;
      }

      if (module === 'categories' && recordId && langId) {
        const catId = typeof recordId === 'string' ? parseInt(recordId, 10) : recordId;
        if (!isNaN(catId)) {
          const title = fieldValues.title || fieldValues.name || '';
          const description = fieldValues.description || '';
          if (title) {
            await this.prisma.contentTranslation.upsert({
              where: {
                categoryId_languageId: {
                  categoryId: catId,
                  languageId: langId,
                },
              },
              update: {
                title,
                description,
              },
              create: {
                categoryId: catId,
                languageId: langId,
                title,
                description,
              },
            });
            savedCount++;
          }
        }
      } else if (module === 'festivals' && recordId && langId) {
        const festId = typeof recordId === 'string' ? parseInt(recordId, 10) : recordId;
        if (!isNaN(festId)) {
          const name = fieldValues.name || fieldValues.title || '';
          const description = fieldValues.description || '';
          if (name) {
            await this.prisma.festivalTranslation.upsert({
              where: {
                festivalId_languageId: {
                  festivalId: festId,
                  languageId: langId,
                },
              },
              update: {
                name,
                description,
              },
              create: {
                festivalId: festId,
                languageId: langId,
                name,
                description,
              },
            });
            savedCount++;
          }
        }
      } else if (module === 'cms' && recordId) {
        const pageKey = String(recordId).toLowerCase();
        const settingKey = `cms_${pageKey}_${langCode.toLowerCase()}`;
        await this.prisma.appSetting.upsert({
          where: { key: settingKey },
          update: {
            value: JSON.stringify(fieldValues),
            description: `CMS translation for ${pageKey} in ${langCode.toUpperCase()}`,
          },
          create: {
            key: settingKey,
            value: JSON.stringify(fieldValues),
            description: `CMS translation for ${pageKey} in ${langCode.toUpperCase()}`,
          },
        });
        savedCount++;
      } else if (module === 'ticker' || module === 'branding') {
        const settingKey = `localized_${module}_${langCode.toLowerCase()}`;
        await this.prisma.appSetting.upsert({
          where: { key: settingKey },
          update: {
            value: JSON.stringify(fieldValues),
            description: `Localized ${module} in ${langCode.toUpperCase()}`,
          },
          create: {
            key: settingKey,
            value: JSON.stringify(fieldValues),
            description: `Localized ${module} in ${langCode.toUpperCase()}`,
          },
        });
        savedCount++;
      } else if (module === 'temple_types' && recordId) {
        const typeKey = `temple_type_${recordId}_${langCode.toLowerCase()}`;
        await this.prisma.appSetting.upsert({
          where: { key: typeKey },
          update: {
            value: JSON.stringify(fieldValues),
            description: `Localized temple type ${recordId} in ${langCode.toUpperCase()}`,
          },
          create: {
            key: typeKey,
            value: JSON.stringify(fieldValues),
            description: `Localized temple type ${recordId} in ${langCode.toUpperCase()}`,
          },
        });
        savedCount++;
      } else if (module === 'devotional_contents' && recordId) {
        const contentKey = `devotional_content_${recordId}_${langCode.toLowerCase()}`;
        await this.prisma.appSetting.upsert({
          where: { key: contentKey },
          update: {
            value: JSON.stringify(fieldValues),
            description: `Localized devotional content ${recordId} in ${langCode.toUpperCase()}`,
          },
          create: {
            key: contentKey,
            value: JSON.stringify(fieldValues),
            description: `Localized devotional content ${recordId} in ${langCode.toUpperCase()}`,
          },
        });
        savedCount++;
      }
    }

    return {
      success: true,
      savedCount,
      message: `Successfully saved ${savedCount} localized records into MariaDB!`,
    };
  }

  // =========================================================================
  // LATEST UPDATES & FLASH NOTIFICATION BROADCAST SYSTEM
  // =========================================================================
  private async ensureLatestUpdatesTable() {
    try {
      await this.prisma.$queryRawUnsafe(`
        CREATE TABLE IF NOT EXISTS \`latest_updates\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`title\` VARCHAR(200) NOT NULL,
          \`message\` TEXT NOT NULL,
          \`category\` VARCHAR(50) NOT NULL DEFAULT 'general',
          \`target_audience\` VARCHAR(40) NOT NULL DEFAULT 'ALL',
          \`delivery_channel\` VARCHAR(40) NOT NULL DEFAULT 'BOTH',
          \`is_flash\` TINYINT(1) NOT NULL DEFAULT 1,
          \`deep_link_screen\` VARCHAR(100) NULL,
          \`deep_link_title\` VARCHAR(150) NULL,
          \`deep_link_url\` VARCHAR(300) NULL,
          \`sent_count\` INT NOT NULL DEFAULT 0,
          \`skipped_opt_out_count\` INT NOT NULL DEFAULT 0,
          \`sent_by_name\` VARCHAR(120) NULL,
          \`is_active\` TINYINT(1) NOT NULL DEFAULT 1,
          \`expires_at\` DATETIME NULL,
          \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    } catch { }
  }

  @Get('latest-updates')
  async getLatestUpdatesHistory(@Query() query: any) {
    await this.ensureLatestUpdatesTable();
    const page = Math.max(1, parseInt(query.page || '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(query.limit || '20', 10)));
    const offset = (page - 1) * limit;
    const search = (query.search || '').trim();
    const audience = (query.audience || 'ALL_FILTER').trim();
    const channel = (query.channel || 'ALL_FILTER').trim();

    const conditions: string[] = ['1=1'];
    const params: any[] = [];

    if (search) {
      conditions.push('(title LIKE ? OR message LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }
    if (audience && audience !== 'ALL_FILTER') {
      conditions.push('target_audience = ?');
      params.push(audience);
    }
    if (channel && channel !== 'ALL_FILTER') {
      conditions.push('delivery_channel = ?');
      params.push(channel);
    }

    const whereSql = conditions.join(' AND ');
    const countRows: any[] = await this.prisma.$queryRawUnsafe(
      `SELECT COUNT(*) AS cnt FROM \`latest_updates\` WHERE ${whereSql}`,
      ...params,
    );
    const total = Number(countRows?.[0]?.cnt || 0);

    const rows: any[] = await this.prisma.$queryRawUnsafe(
      `SELECT id, title, message, category, target_audience, delivery_channel, is_flash,
              deep_link_screen, deep_link_title, deep_link_url, sent_count,
              skipped_opt_out_count, sent_by_name, is_active, expires_at, created_at
       FROM \`latest_updates\`
       WHERE ${whereSql}
       ORDER BY created_at DESC, id DESC
       LIMIT ? OFFSET ?`,
      ...params,
      limit,
      offset,
    );

    const [optedInCount, optedOutCount, activeFlashRows] = await Promise.all([
      this.prisma.appUser.count({ where: { isDeleted: false, isSuspended: false, devotionalUpdatesEnabled: true } }),
      this.prisma.appUser.count({ where: { isDeleted: false, isSuspended: false, devotionalUpdatesEnabled: false } }),
      this.prisma.$queryRawUnsafe(`SELECT COUNT(*) AS cnt FROM \`latest_updates\` WHERE is_active = 1 AND is_flash = 1`) as Promise<any[]>,
    ]);

    return {
      success: true,
      data: (rows || []).map((r: any) => ({
        id: Number(r.id),
        title: r.title,
        message: r.message,
        category: r.category,
        targetAudience: r.target_audience,
        deliveryChannel: r.delivery_channel,
        isFlash: Boolean(r.is_flash),
        deepLinkScreen: r.deep_link_screen || '',
        deepLinkTitle: r.deep_link_title || '',
        deepLinkUrl: r.deep_link_url || '',
        sentCount: Number(r.sent_count || 0),
        skippedOptOutCount: Number(r.skipped_opt_out_count || 0),
        sentByName: r.sent_by_name || 'Master Admin',
        isActive: Boolean(r.is_active),
        expiresAt: r.expires_at,
        createdAt: r.created_at,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
      stats: {
        totalBroadcasts: total,
        optedInUsers: optedInCount,
        optedOutUsers: optedOutCount,
        activeFlashCount: Number(activeFlashRows?.[0]?.cnt || 0),
      },
    };
  }

  @Post('latest-updates')
  async createAndBroadcastLatestUpdate(@Body() body: any) {
    await this.ensureLatestUpdatesTable();
    const title = String(body.title || '').trim();
    const message = String(body.message || '').trim();
    const category = String(body.category || 'general').trim() || 'general';
    const targetAudience = ['ALL', 'CUSTOMERS', 'DHARMA_KARTHAS'].includes(body.targetAudience)
      ? body.targetAudience
      : 'ALL';
    const deliveryChannel = ['BOTH', 'IN_APP', 'FLASH'].includes(body.deliveryChannel)
      ? body.deliveryChannel
      : 'BOTH';
    const isFlash = deliveryChannel === 'FLASH' || deliveryChannel === 'BOTH' ? 1 : 0;
    const sendInApp = deliveryChannel === 'IN_APP' || deliveryChannel === 'BOTH';
    const deepLinkScreen = body.deepLinkScreen ? String(body.deepLinkScreen).trim() : null;
    const deepLinkTitle = body.deepLinkTitle ? String(body.deepLinkTitle).trim() : null;
    const deepLinkUrl = body.deepLinkUrl ? String(body.deepLinkUrl).trim() : null;
    const sentByName = body.sentByName ? String(body.sentByName).trim() : 'Master Admin';
    const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;

    if (!title || !message) {
      throw new BadRequestException('Title and message are required.');
    }

    const allActiveUsers = await this.prisma.appUser.findMany({
      where: { isDeleted: false, isSuspended: false },
      select: {
        id: true,
        addressLine: true,
        devotionalUpdatesEnabled: true,
        _count: { select: { templeMemberships: true } },
      },
    });

    const matchingUsers = allActiveUsers.filter((u: any) => {
      const isDk = Boolean(u.addressLine?.startsWith('DK_META:')) || (u._count?.templeMemberships || 0) > 0;
      if (targetAudience === 'DHARMA_KARTHAS') return isDk;
      if (targetAudience === 'CUSTOMERS') return !isDk;
      return true;
    });

    const optedInUsers = matchingUsers.filter((u: any) => u.devotionalUpdatesEnabled !== false);
    const skippedOptOutCount = matchingUsers.length - optedInUsers.length;
    const sentCount = optedInUsers.length;

    const linkPayload = deepLinkUrl || (deepLinkScreen ? `app://${deepLinkScreen}` : null);

    if (sendInApp && optedInUsers.length > 0) {
      const customerBatch: any[] = [];
      const ownerBatch: any[] = [];

      for (const u of optedInUsers) {
        const isDk = Boolean(u.addressLine?.startsWith('DK_META:')) || (u._count?.templeMemberships || 0) > 0;
        if (isDk && (targetAudience === 'DHARMA_KARTHAS' || targetAudience === 'ALL')) {
          ownerBatch.push({
            userId: u.id,
            title,
            message,
            type: category.toUpperCase(),
            linkUrl: linkPayload,
            isRead: false,
          });
        }
        if (!isDk || targetAudience === 'CUSTOMERS') {
          customerBatch.push({
            userId: u.id,
            title,
            message,
            category,
            linkUrl: linkPayload,
            isRead: false,
          });
        }
      }

      if (customerBatch.length > 0) {
        await (this.prisma as any).customerNotification.createMany({ data: customerBatch });
      }
      if (ownerBatch.length > 0) {
        await (this.prisma as any).ownerNotification.createMany({ data: ownerBatch });
      }
    }

    await this.prisma.$executeRawUnsafe(
      `INSERT INTO \`latest_updates\`
        (title, message, category, target_audience, delivery_channel, is_flash,
         deep_link_screen, deep_link_title, deep_link_url, sent_count, skipped_opt_out_count, sent_by_name, is_active, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      title,
      message,
      category,
      targetAudience,
      deliveryChannel,
      isFlash,
      deepLinkScreen,
      deepLinkTitle,
      deepLinkUrl || linkPayload,
      sentCount,
      skippedOptOutCount,
      sentByName,
      expiresAt,
    );

    return {
      success: true,
      message: `Broadcast sent to ${sentCount} opted-in users (${skippedOptOutCount} opted-out users skipped).`,
      sentCount,
      skippedOptOutCount,
    };
  }

  @Patch('latest-updates/:id/toggle')
  async toggleLatestUpdateActive(@Param('id') id: string) {
    await this.ensureLatestUpdatesTable();
    const numId = parseInt(id, 10);
    if (!numId) throw new BadRequestException('Invalid ID');
    await this.prisma.$executeRawUnsafe(
      `UPDATE \`latest_updates\` SET is_active = IF(is_active = 1, 0, 1) WHERE id = ?`,
      numId,
    );
    return { success: true, message: 'Broadcast status updated.' };
  }

  @Delete('latest-updates/:id')
  async deleteLatestUpdate(@Param('id') id: string) {
    await this.ensureLatestUpdatesTable();
    const numId = parseInt(id, 10);
    if (!numId) throw new BadRequestException('Invalid ID');
    await this.prisma.$executeRawUnsafe(`DELETE FROM \`latest_updates\` WHERE id = ?`, numId);
    return { success: true, message: 'Broadcast deleted from history.' };
  }
}
