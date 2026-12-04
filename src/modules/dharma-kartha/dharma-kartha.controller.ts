import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  UnauthorizedException,
  ForbiddenException,
  UseGuards,
} from '@nestjs/common';
import { DharmaKarthaService } from './dharma-kartha.service';
import { DharmaKarthaM2Service } from './dharma-kartha-m2.service';
import {
  AddTempleStaffDto,
  CreateAnnouncementDto,
  CreateFaqDto,
  UpdateAnnouncementDto,
  UpdateFacilitiesAndVisitorInfoDto,
  UpdateFaqDto,
  UpdateTempleStaffRoleDto,
} from './dto/dharma-kartha.dto';
import { decodeAndValidateBase64Image } from '../../common/security/upload-validator';
import {
  Public,
  Roles,
  AdminOnly,
  TempleAccess,
  CurrentUser,
  CurrentAdmin,
  AuthenticatedUser,
  AuthenticatedAdmin,
} from '../../common/security/decorators';
import { TempleOwnershipGuard } from '../../common/security/guards';

@Controller('dharma-kartha')
export class DharmaKarthaController {
  constructor(
    private readonly dkService: DharmaKarthaService,
    private readonly dkM2Service: DharmaKarthaM2Service,
  ) {}

  // 1. GET /api/v1/dharma-kartha/dashboard
  @Roles('DHARMA_KARTHA')
  @Get('dashboard')
  async getDashboard(@CurrentUser() principal: AuthenticatedUser) {
    return this.dkService.getDashboardStats(principal.id);
  }

  // 2. GET /api/v1/dharma-kartha/profile
  @Roles('DHARMA_KARTHA')
  @Get('profile')
  async getProfile(@CurrentUser() principal: AuthenticatedUser) {
    return this.dkService.getOwnerProfile(principal.id);
  }

  // 3. GET /api/v1/dharma-kartha/temples
  @Roles('DHARMA_KARTHA')
  @Get('temples')
  async getMyTemples(
    @CurrentUser() principal: AuthenticatedUser,
    @Query() query: any,
  ) {
    if (query.page || query.limit || query.search || query.status) {
      return this.dkService.getAuthorizedTemplesPaginated(principal.id, query);
    }
    return this.dkService.getAuthorizedTemples(principal.id);
  }

  // 3b. GET /api/v1/dharma-kartha/public/temples (Approved & Published Temples for Public Website)
  @Public()
  @Get('public/temples')
  async getPublicPublishedTemples() {
    return this.dkService.getPublicPublishedTemples();
  }

  // 3c. GET /api/v1/dharma-kartha/public/temples/:slugOrName/details
  @Public()
  @Get('public/temples/:slugOrName/details')
  async getPublicTempleDetails(@Param('slugOrName') slugOrName: string) {
    return this.dkService.getPublicTempleDetails(slugOrName);
  }

  // 3d. POST /api/v1/dharma-kartha/temples/claim (Submit Ownership Claim)
  @Roles('DHARMA_KARTHA')
  @Post('temples/claim')
  async claimOwnership(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: any,
  ) {
    return this.dkService.claimTempleOwnership(principal.id, body);
  }

  // =========================================================
  // TEMPLE TIMINGS CONTROLLER ENDPOINTS
  // =========================================================

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess()
  @Get('temples/:id/timings')
  async getTempleTimings(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const result = await this.dkService.getTempleTimings(principal.id, parseInt(id, 10));
    if (!result.success && result.statusCode === 403) {
      throw new UnauthorizedException(result.message);
    }
    return result;
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess()
  @Post('temples/:id/timings')
  async addTempleTiming(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    const result = await this.dkService.addTempleTiming(principal.id, parseInt(id, 10), body);
    if (!result.success && result.statusCode === 403) {
      throw new UnauthorizedException(result.message);
    }
    return result;
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess()
  @Patch('temples/:id/timings/:timingId')
  async updateTempleTiming(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
    @Param('timingId') timingId: string,
    @Body() body: any,
  ) {
    const result = await this.dkService.updateTempleTiming(
      principal.id,
      parseInt(id, 10),
      parseInt(timingId, 10),
      body,
    );
    if (!result.success && result.statusCode === 403) {
      throw new UnauthorizedException(result.message);
    }
    return result;
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess()
  @Delete('temples/:id/timings/:timingId')
  async deleteTempleTiming(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
    @Param('timingId') timingId: string,
  ) {
    const result = await this.dkService.deleteTempleTiming(
      principal.id,
      parseInt(id, 10),
      parseInt(timingId, 10),
    );
    if (!result.success && result.statusCode === 403) {
      throw new UnauthorizedException(result.message);
    }
    return result;
  }

  // =========================================================
  // FESTIVALS & EVENTS CONTROLLER ENDPOINTS
  // =========================================================

  @Roles('DHARMA_KARTHA')
  @Get('festivals')
  async getFestivals(
    @CurrentUser() principal: AuthenticatedUser,
    @Query() query: any,
  ) {
    const templeId = query.templeId ? parseInt(query.templeId, 10) : undefined;
    return this.dkService.getOwnerFestivals(principal.id, templeId);
  }

  @Roles('DHARMA_KARTHA')
  @Get('festivals/:id')
  async getFestivalById(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.dkService.getOwnerFestivalById(principal.id, parseInt(id, 10));
  }

  @Roles('DHARMA_KARTHA')
  @Post('festivals')
  async addFestival(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: any,
  ) {
    const result = await this.dkService.addTempleFestival(principal.id, body);
    if (!result.success && result.statusCode === 403) {
      throw new UnauthorizedException(result.message);
    }
    return result;
  }

  @Roles('DHARMA_KARTHA')
  @Patch('festivals/:id')
  async updateFestival(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    const result = await this.dkService.updateTempleFestival(principal.id, parseInt(id, 10), body);
    if (!result.success && result.statusCode === 403) {
      throw new UnauthorizedException(result.message);
    }
    return result;
  }

  @Roles('DHARMA_KARTHA')
  @Delete('festivals/:id')
  async deleteFestival(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.dkService.deleteTempleFestival(principal.id, parseInt(id, 10));
  }

  @Roles('DHARMA_KARTHA')
  @Get('events')
  async getEvents(
    @CurrentUser() principal: AuthenticatedUser,
    @Query() query: any,
  ) {
    const templeId = query.templeId ? parseInt(query.templeId, 10) : undefined;
    return this.dkService.getOwnerEvents(principal.id, templeId);
  }

  @Roles('DHARMA_KARTHA')
  @Get('events/:id')
  async getEventById(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.dkService.getOwnerEventById(principal.id, parseInt(id, 10));
  }

  @Roles('DHARMA_KARTHA')
  @Post('events')
  async addEvent(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: any,
  ) {
    const result = await this.dkService.addTempleEvent(principal.id, body);
    if (!result.success && result.statusCode === 403) {
      throw new UnauthorizedException(result.message);
    }
    return result;
  }

  @Roles('DHARMA_KARTHA')
  @Patch('events/:id')
  async updateEvent(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    const result = await this.dkService.updateTempleEvent(principal.id, parseInt(id, 10), body);
    if (!result.success && result.statusCode === 403) {
      throw new UnauthorizedException(result.message);
    }
    return result;
  }

  @Roles('DHARMA_KARTHA')
  @Delete('events/:id')
  async deleteEvent(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.dkService.deleteTempleEvent(principal.id, parseInt(id, 10));
  }

  @Public()
  @Get('public/temples/:slugOrName/festivals')
  async getPublicTempleFestivals(@Param('slugOrName') slugOrName: string) {
    return this.dkService.getPublicTempleFestivals(slugOrName);
  }

  @Public()
  @Get('general/calendar')
  async getHinduCalendar(@Query() query: any) {
    return this.dkService.getHinduFestivalCalendar(query);
  }

  // =========================================================
  // GALLERY MEDIA ENDPOINTS
  // =========================================================

  @Roles('DHARMA_KARTHA')
  @Get('media')
  async getMedia(
    @CurrentUser() principal: AuthenticatedUser,
    @Query() query: any,
  ) {
    const templeId = query.templeId ? parseInt(query.templeId, 10) : undefined;
    return this.dkService.getOwnerMedia(principal.id, templeId, query.status);
  }

  @Roles('DHARMA_KARTHA')
  @Get('media/:id')
  async getMediaById(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.dkService.getOwnerMediaById(principal.id, parseInt(id, 10));
  }

  @Roles('DHARMA_KARTHA')
  @Post('media')
  async uploadMedia(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: any,
  ) {
    const result = await this.dkService.uploadTempleMedia(principal.id, body);
    if (!result.success && result.statusCode === 403) {
      throw new UnauthorizedException(result.message);
    }
    return result;
  }

  @Roles('DHARMA_KARTHA')
  @Patch('media/:id')
  async updateMedia(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    const result = await this.dkService.updateTempleMedia(principal.id, parseInt(id, 10), body);
    if (!result.success && result.statusCode === 403) {
      throw new UnauthorizedException(result.message);
    }
    return result;
  }

  @Roles('DHARMA_KARTHA')
  @Delete('media/:id')
  async deleteMedia(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const result = await this.dkService.deleteTempleMedia(principal.id, parseInt(id, 10));
    if (!result.success && result.statusCode === 403) {
      throw new UnauthorizedException(result.message);
    }
    return result;
  }

  @Public()
  @Get('public/temples/:slugOrName/gallery')
  async getPublicGallery(@Param('slugOrName') slugOrName: string) {
    return this.dkService.getPublicTempleGallery(slugOrName);
  }

  // =========================================================
  // SUPER ADMIN REVIEW ENDPOINTS
  // =========================================================

  @AdminOnly()
  @Post('admin/review-claim')
  async reviewClaim(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body() body: { claimRequestId: number; approve: boolean; notes?: string },
  ) {
    return this.dkService.reviewClaimAsAdmin(admin.email, body.claimRequestId, body.approve, body.notes);
  }

  @AdminOnly()
  @Get('admin/temples')
  async getAdminTemples(@Query() query: any) {
    return this.dkService.getAllTemplesForAdmin(query);
  }

  @AdminOnly()
  @Put('admin/temples/:id/review')
  async reviewTemplePut(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.dkService.reviewTempleAsAdmin(parseInt(id, 10), body, admin.email);
  }

  @AdminOnly()
  @Post('admin/temples/:id/review')
  async reviewTemplePost(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.dkService.reviewTempleAsAdmin(parseInt(id, 10), body, admin.email);
  }

  @Roles('DHARMA_KARTHA')
  @Post('upload-image')
  async uploadImage(@CurrentUser() principal: AuthenticatedUser, @Body() body: any) {
    if (principal.dharmaKarthaStatus === 'REJECTED' || principal.dharmaKarthaStatus === 'SUSPENDED') {
      throw new ForbiddenException('Dharma Kartha account is not permitted to upload temple media.');
    }
    if (body?.imageBase64) {
      decodeAndValidateBase64Image(body.imageBase64, 10 * 1024 * 1024);
    }
    return this.dkService.uploadImage(body);
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess()
  @Get('temples/:id')
  async getTempleDetails(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const result = await this.dkService.getTempleDetails(principal.id, parseInt(id, 10));
    if (!result.success && result.statusCode === 403) {
      throw new UnauthorizedException(result.message);
    }
    return result;
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess()
  @Patch('temples/:id')
  async updateTemple(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    const result = await this.dkService.updateTemple(principal.id, parseInt(id, 10), body);
    if (!result.success && result.statusCode === 403) {
      throw new UnauthorizedException(result.message);
    }
    return result;
  }

  @Roles('DHARMA_KARTHA')
  @Post('temples')
  async createTemple(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: any,
  ) {
    return this.dkService.createTemple(principal.id, body);
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess()
  @Post('temples/:id/deletion-request')
  async requestDeletion(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.dkService.requestTempleDeletion(principal.id, parseInt(id, 10), body?.reason || 'Owner request');
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess()
  @Delete('temples/:id')
  async deleteTemple(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const result = await this.dkService.deleteTemple(principal.id, parseInt(id, 10));
    if (!result.success && result.statusCode === 403) {
      throw new UnauthorizedException(result.message);
    }
    return result;
  }

  // =========================================================
  // M2: ANNOUNCEMENTS, FAQs, FACILITIES & STAFF PERMISSIONS
  // =========================================================

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess()
  @Get('temples/:id/announcements')
  async getTempleAnnouncements(@Param('id') id: string) {
    return this.dkM2Service.getAnnouncements(parseInt(id, 10));
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR')
  @Post('temples/:id/announcements')
  async createTempleAnnouncement(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: CreateAnnouncementDto,
  ) {
    return this.dkM2Service.createAnnouncement(principal.id, parseInt(id, 10), dto);
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR')
  @Patch('temples/:id/announcements/:announcementId')
  async updateTempleAnnouncement(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
    @Param('announcementId') announcementId: string,
    @Body() dto: UpdateAnnouncementDto,
  ) {
    return this.dkM2Service.updateAnnouncement(
      principal.id,
      parseInt(id, 10),
      parseInt(announcementId, 10),
      dto,
    );
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR')
  @Delete('temples/:id/announcements/:announcementId')
  async deleteTempleAnnouncement(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
    @Param('announcementId') announcementId: string,
  ) {
    return this.dkM2Service.deleteAnnouncement(
      principal.id,
      parseInt(id, 10),
      parseInt(announcementId, 10),
    );
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess()
  @Get('temples/:id/faqs')
  async getTempleFaqs(@Param('id') id: string) {
    return this.dkM2Service.getFaqs(parseInt(id, 10));
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR')
  @Post('temples/:id/faqs')
  async createTempleFaq(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: CreateFaqDto,
  ) {
    return this.dkM2Service.createFaq(principal.id, parseInt(id, 10), dto);
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR')
  @Patch('temples/:id/faqs/:faqId')
  async updateTempleFaq(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
    @Param('faqId') faqId: string,
    @Body() dto: UpdateFaqDto,
  ) {
    return this.dkM2Service.updateFaq(
      principal.id,
      parseInt(id, 10),
      parseInt(faqId, 10),
      dto,
    );
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR')
  @Delete('temples/:id/faqs/:faqId')
  async deleteTempleFaq(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
    @Param('faqId') faqId: string,
  ) {
    return this.dkM2Service.deleteFaq(principal.id, parseInt(id, 10), parseInt(faqId, 10));
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess()
  @Get('temples/:id/facilities-visitor-info')
  async getFacilitiesAndVisitorInfo(@Param('id') id: string) {
    return this.dkM2Service.getFacilitiesAndVisitorInfo(parseInt(id, 10));
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR')
  @Patch('temples/:id/facilities-visitor-info')
  async updateFacilitiesAndVisitorInfo(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateFacilitiesAndVisitorInfoDto,
  ) {
    return this.dkM2Service.updateFacilitiesAndVisitorInfo(
      principal.id,
      parseInt(id, 10),
      dto,
    );
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  @Get('temples/:id/staff')
  async listTempleStaff(@Param('id') id: string) {
    return this.dkM2Service.listTempleStaff(parseInt(id, 10));
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  @Post('temples/:id/staff')
  async addTempleStaff(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: AddTempleStaffDto,
  ) {
    return this.dkM2Service.addTempleStaff(principal.id, parseInt(id, 10), dto);
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  @Patch('temples/:id/staff/:membershipId')
  async updateTempleStaffRole(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
    @Param('membershipId') membershipId: string,
    @Body() dto: UpdateTempleStaffRoleDto,
  ) {
    return this.dkM2Service.updateTempleStaffRole(
      principal.id,
      parseInt(id, 10),
      parseInt(membershipId, 10),
      dto,
    );
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  @Delete('temples/:id/staff/:membershipId')
  async revokeTempleStaff(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
    @Param('membershipId') membershipId: string,
  ) {
    return this.dkM2Service.revokeTempleStaff(
      principal.id,
      parseInt(id, 10),
      parseInt(membershipId, 10),
    );
  }

  @Public()
  @Get('public/temples/:slugOrId/announcements')
  async getPublicTempleAnnouncements(@Param('slugOrId') slugOrId: string) {
    return this.dkM2Service.getPublicAnnouncements(slugOrId);
  }

  @Public()
  @Get('public/temples/:slugOrId/faqs')
  async getPublicTempleFaqs(@Param('slugOrId') slugOrId: string) {
    return this.dkM2Service.getPublicFaqs(slugOrId);
  }

  @Public()
  @Get('public/temples/:slugOrId/full-profile')
  async getPublicFullTempleProfile(@Param('slugOrId') slugOrId: string) {
    return this.dkM2Service.getPublicFullTempleProfile(slugOrId);
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  @Get('temples/:id/documents')
  async listVerificationDocuments(@Param('id') id: string) {
    return this.dkM2Service.listVerificationDocuments(parseInt(id, 10));
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  @Post('temples/:id/documents')
  async uploadVerificationDocument(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: { docType?: string; fileName?: string; base64Data: string },
  ) {
    return this.dkM2Service.uploadVerificationDocument(principal.id, parseInt(id, 10), body);
  }

  @Roles('DHARMA_KARTHA')
  @UseGuards(TempleOwnershipGuard)
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  @Post('temples/:id/resubmit')
  async resubmitTemple(
    @CurrentUser() principal: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: { notes?: string },
  ) {
    return this.dkM2Service.resubmitTempleForVerification(principal.id, parseInt(id, 10), body?.notes);
  }
}
