import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Query,
  Body,
  Headers,
  Req,
  ParseIntPipe,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SplashService } from './splash.service';
import { Request } from 'express';
import { Public, AdminOnly, CurrentAdmin, AuthenticatedAdmin } from '../../common/security/decorators';
import { validateImageSignature, decodeAndValidateBase64Image } from '../../common/security/upload-validator';

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/jpg']);
const MAX_SPLASH_UPLOAD_BYTES = 10 * 1024 * 1024;

@Controller()
export class SplashController {
  constructor(private readonly splashService: SplashService) {}

  // 1. PUBLIC MOBILE ENDPOINT: GET /api/v1/mobile/splash/active
  @Public()
  @Get('mobile/splash/active')
  async getActiveSplash(
    @Query('platform') platform: string = 'ALL',
    @Req() req: Request,
  ) {
    const host = req.get('host') || 'localhost:4005';
    return await this.splashService.getActiveSplash(platform, host);
  }

  // 2. ADMIN LIST: GET /api/v1/admin/splash
  @AdminOnly()
  @Get('admin/splash')
  async listAdminSplashAssets(
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('platform') platform?: string,
    @Query('sortBy') sortBy?: string,
    @Query('sortOrder') sortOrder?: 'asc' | 'desc',
    @Req() req?: Request,
  ) {
    const host = req?.get('host') || 'localhost:4005';
    return await this.splashService.listAdminSplashAssets({
      page,
      limit,
      search,
      status,
      platform,
      sortBy,
      sortOrder,
      reqHost: host,
    });
  }

  // 3. ADMIN GET SINGLE: GET /api/v1/admin/splash/:id
  @AdminOnly()
  @Get('admin/splash/:id')
  async getSplashById(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
  ) {
    const host = req.get('host') || 'localhost:4005';
    return await this.splashService.getSplashById(id, host);
  }

  // 4. ADMIN UPLOAD & CREATE: POST /api/v1/admin/splash
  @AdminOnly()
  @Post('admin/splash')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_SPLASH_UPLOAD_BYTES } }))
  async createSplash(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @UploadedFile() file: any,
    @Body() body: any,
  ) {
    let resolvedMime = body.mimeType;
    if (file?.buffer) {
      const validated = validateImageSignature(file.buffer, file.originalname, MAX_SPLASH_UPLOAD_BYTES);
      resolvedMime = validated.mime;
    } else if (body.imageBase64) {
      const { image } = decodeAndValidateBase64Image(body.imageBase64, MAX_SPLASH_UPLOAD_BYTES);
      resolvedMime = image.mime;
    }
    return await this.splashService.createSplashAsset({
      title: body.title,
      description: body.description,
      imageBase64: body.imageBase64,
      fileBuffer: file ? file.buffer : undefined,
      fileName: file ? file.originalname : undefined,
      mimeType: resolvedMime,
      platform: body.platform,
      status: body.status,
      scheduledStart: body.scheduledStart,
      scheduledEnd: body.scheduledEnd,
      adminEmail: admin.email,
    });
  }

  // 5. ADMIN PUBLISH: POST /api/v1/admin/splash/:id/publish
  @AdminOnly()
  @Post('admin/splash/:id/publish')
  async publishSplash(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return await this.splashService.publishSplashAsset(id, admin.email);
  }

  // 6. ADMIN UNPUBLISH: POST /api/v1/admin/splash/:id/unpublish
  @AdminOnly()
  @Post('admin/splash/:id/unpublish')
  async unpublishSplash(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return await this.splashService.unpublishSplashAsset(id, admin.email);
  }

  // 7. ADMIN ARCHIVE: POST /api/v1/admin/splash/:id/archive
  @AdminOnly()
  @Post('admin/splash/:id/archive')
  async archiveSplash(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return await this.splashService.archiveSplashAsset(id, admin.email);
  }

  // 8. ADMIN RESTORE: POST /api/v1/admin/splash/:id/restore
  @AdminOnly()
  @Post('admin/splash/:id/restore')
  async restoreSplash(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return await this.splashService.restoreSplashAsset(id, admin.email);
  }
}

