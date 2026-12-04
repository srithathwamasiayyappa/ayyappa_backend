import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  AdminOnly,
  AuthenticatedAdmin,
  AuthenticatedUser,
  CurrentAdmin,
  CurrentUser,
  Public,
  Roles,
  TempleAccess,
} from '../../common/security/decorators';
import { TempleOwnershipGuard } from '../../common/security/guards';
import {
  AdminModerateServiceDto,
  CancelBookingDto,
  CreatePoojaCategoryDto,
  CreatePoojaScheduleDto,
  CreatePoojaTemplateDto,
  CreatePoojaBookingDto,
  CreateScheduleExceptionDto,
  CreateTemplePoojaServiceDto,
  DharmaKarthaApproveBookingDto,
  DharmaKarthaAssignStaffDto,
  DharmaKarthaCompleteBookingDto,
  DharmaKarthaRejectBookingDto,
  GenerateSlotsDto,
  HoldSlotDto,
  QuoteBookingDto,
  RescheduleBookingDto,
  UpdatePoojaCategoryDto,
  UpdatePoojaFeatureFlagsDto,
  UpdatePoojaScheduleDto,
  UpdatePoojaTemplateDto,
  UpdateSlotDto,
  UpdateTemplePoojaServiceDto,
} from './dto/pooja-booking.dto';
import { PoojaBookingService } from './pooja-booking.service';
import { PoojaCatalogService } from './pooja-catalog.service';
import { PoojaFeatureFlagsService } from './pooja-feature-flags.service';

@Controller()
export class PoojaPublicController {
  constructor(
    private readonly catalogService: PoojaCatalogService,
    private readonly featureFlags: PoojaFeatureFlagsService,
  ) {}

  @Public()
  @Get('pooja-categories')
  listPublicCategories() {
    return this.catalogService.listCategories(false);
  }

  @Public()
  @Get('pooja-feature-flags')
  getPublicFeatureFlags() {
    return this.featureFlags.getFlags();
  }

  @Public()
  @Get('temples/:templeId/pooja-services')
  listPublicTempleServices(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Query('categoryId') categoryId?: string,
    @Query('deliveryType') deliveryType?: string,
    @Query('pricingModel') pricingModel?: string,
    @Query('search') search?: string,
    @Query('lang') lang?: string,
  ) {
    return this.catalogService.listPublicTempleServices(templeId, {
      categoryId: categoryId ? Number(categoryId) : undefined,
      deliveryType,
      pricingModel,
      search,
      lang,
    });
  }

  @Public()
  @Get('temples/:templeId/pooja-services/:serviceId')
  getPublicServiceDetail(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('serviceId', ParseIntPipe) serviceId: number,
    @Query('lang') lang?: string,
  ) {
    return this.catalogService.getPublicServiceDetail(templeId, serviceId, lang);
  }

  @Public()
  @Get('temples/:templeId/pooja-services/:serviceId/availability')
  getPublicAvailability(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('serviceId', ParseIntPipe) serviceId: number,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.catalogService.getPublicServiceAvailability(
      templeId,
      serviceId,
      fromDate,
      toDate,
    );
  }

  @Public()
  @Get('temples/:templeId/pooja-services/:serviceId/slots')
  getPublicSlots(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('serviceId', ParseIntPipe) serviceId: number,
    @Query('date') date?: string,
  ) {
    if (!date) {
      throw new BadRequestException('Query parameter date (YYYY-MM-DD) is required');
    }
    return this.catalogService.getPublicServiceSlots(templeId, serviceId, date);
  }
}

@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookingService: PoojaBookingService) {}

  @Post('quote')
  quoteBooking(@Body() dto: QuoteBookingDto) {
    return this.bookingService.quoteBooking(dto);
  }

  @Post('hold')
  holdSlot(@CurrentUser() user: AuthenticatedUser, @Body() dto: HoldSlotDto) {
    return this.bookingService.holdSlot(user.id, dto);
  }

  @Post()
  createBooking(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePoojaBookingDto,
  ) {
    return this.bookingService.createBooking(user.id, dto);
  }

  @Get('me')
  listMyBookings(
    @CurrentUser() user: AuthenticatedUser,
    @Query('status') status?: string,
  ) {
    return this.bookingService.listMyBookings(user.id, status);
  }

  @Get(':bookingId')
  getMyBookingDetail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('bookingId', ParseIntPipe) bookingId: number,
  ) {
    return this.bookingService.getMyBookingDetail(user.id, bookingId);
  }

  @Post(':bookingId/cancel-request')
  cancelMyBooking(
    @CurrentUser() user: AuthenticatedUser,
    @Param('bookingId', ParseIntPipe) bookingId: number,
    @Body() dto: CancelBookingDto,
  ) {
    return this.bookingService.cancelMyBooking(user.id, bookingId, dto);
  }

  @Post(':bookingId/reschedule-request')
  rescheduleMyBooking(
    @CurrentUser() user: AuthenticatedUser,
    @Param('bookingId', ParseIntPipe) bookingId: number,
    @Body() dto: RescheduleBookingDto,
  ) {
    return this.bookingService.rescheduleMyBooking(user.id, bookingId, dto);
  }
}

@Controller('dharma-kartha/temples/:templeId')
@Roles('DHARMA_KARTHA')
@UseGuards(TempleOwnershipGuard)
export class DharmaKarthaPoojaController {
  constructor(
    private readonly catalogService: PoojaCatalogService,
    private readonly bookingService: PoojaBookingService,
  ) {}

  @Get('pooja-services')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR', 'PRIEST', 'VIEWER')
  listServices(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Query('status') status?: string,
  ) {
    return this.catalogService.listDharmaKarthaServices(templeId, status);
  }

  @Post('pooja-services')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR')
  createService(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Body() dto: CreateTemplePoojaServiceDto,
  ) {
    return this.catalogService.createTempleService(templeId, dto);
  }

  @Patch('pooja-services/:serviceId')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR')
  updateService(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('serviceId', ParseIntPipe) serviceId: number,
    @Body() dto: UpdateTemplePoojaServiceDto,
  ) {
    return this.catalogService.updateTempleService(templeId, serviceId, dto);
  }

  @Delete('pooja-services/:serviceId')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  deleteOrArchiveService(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('serviceId', ParseIntPipe) serviceId: number,
  ) {
    return this.catalogService.deleteOrArchiveTempleService(templeId, serviceId);
  }

  @Get('pooja-services/:serviceId/schedules')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR', 'PRIEST', 'VIEWER')
  listSchedules(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('serviceId', ParseIntPipe) serviceId: number,
  ) {
    return this.catalogService.listSchedules(templeId, serviceId);
  }

  @Post('pooja-services/:serviceId/schedules')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR')
  createSchedule(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('serviceId', ParseIntPipe) serviceId: number,
    @Body() dto: CreatePoojaScheduleDto,
  ) {
    return this.catalogService.createSchedule(templeId, serviceId, dto);
  }

  @Patch('pooja-schedules/:scheduleId')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR')
  updateSchedule(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('scheduleId', ParseIntPipe) scheduleId: number,
    @Body() dto: UpdatePoojaScheduleDto,
  ) {
    return this.catalogService.updateSchedule(templeId, scheduleId, dto);
  }

  @Delete('pooja-schedules/:scheduleId')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  deleteSchedule(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('scheduleId', ParseIntPipe) scheduleId: number,
  ) {
    return this.catalogService.deleteSchedule(templeId, scheduleId);
  }

  @Get('pooja-services/:serviceId/exceptions')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR', 'PRIEST', 'VIEWER')
  listExceptions(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('serviceId', ParseIntPipe) serviceId: number,
  ) {
    return this.catalogService.listExceptions(templeId, serviceId);
  }

  @Post('pooja-services/:serviceId/exceptions')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR')
  createException(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('serviceId', ParseIntPipe) serviceId: number,
    @Body() dto: CreateScheduleExceptionDto,
  ) {
    return this.catalogService.createException(templeId, serviceId, dto);
  }

  @Delete('pooja-exceptions/:exceptionId')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  deleteException(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('exceptionId', ParseIntPipe) exceptionId: number,
  ) {
    return this.catalogService.deleteException(templeId, exceptionId);
  }

  @Post('pooja-services/:serviceId/generate-slots')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR')
  generateSlots(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('serviceId', ParseIntPipe) serviceId: number,
    @Body() dto: GenerateSlotsDto,
  ) {
    return this.catalogService.generateSlots(templeId, serviceId, dto);
  }

  @Get('pooja-slots')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR', 'PRIEST', 'VIEWER')
  listSlots(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Query('serviceId') serviceId?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.catalogService.listDharmaKarthaSlots(
      templeId,
      serviceId ? Number(serviceId) : undefined,
      fromDate,
      toDate,
    );
  }

  @Patch('pooja-slots/:slotId')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR')
  updateSlot(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('slotId', ParseIntPipe) slotId: number,
    @Body() dto: UpdateSlotDto,
  ) {
    return this.catalogService.updateSlot(templeId, slotId, dto);
  }

  @Get('bookings')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR', 'PRIEST', 'VIEWER')
  listBookings(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Query('status') status?: string,
    @Query('date') date?: string,
    @Query('serviceId') serviceId?: string,
  ) {
    return this.bookingService.listTempleBookings(templeId, {
      status,
      date,
      serviceId: serviceId ? Number(serviceId) : undefined,
    });
  }

  @Get('bookings/analytics')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR', 'VIEWER')
  getBookingAnalytics(@Param('templeId', ParseIntPipe) templeId: number) {
    return this.bookingService.getTempleAnalytics(templeId);
  }

  @Post('bookings/:bookingId/approve')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  approveBooking(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('bookingId', ParseIntPipe) bookingId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: DharmaKarthaApproveBookingDto,
  ) {
    return this.bookingService.approveBooking(templeId, bookingId, user.id, dto);
  }

  @Post('bookings/:bookingId/reject')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  rejectBooking(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('bookingId', ParseIntPipe) bookingId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: DharmaKarthaRejectBookingDto,
  ) {
    return this.bookingService.rejectBooking(templeId, bookingId, user.id, dto);
  }

  @Post('bookings/:bookingId/assign-staff')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  assignStaff(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('bookingId', ParseIntPipe) bookingId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: DharmaKarthaAssignStaffDto,
  ) {
    return this.bookingService.assignStaff(templeId, bookingId, user.id, dto);
  }

  @Post('bookings/:bookingId/complete')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'PRIEST')
  completeBooking(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('bookingId', ParseIntPipe) bookingId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: DharmaKarthaCompleteBookingDto,
  ) {
    return this.bookingService.completeBooking(templeId, bookingId, user.id, dto);
  }
}

@Controller('admin')
@AdminOnly()
export class AdminPoojaController {
  constructor(
    private readonly catalogService: PoojaCatalogService,
    private readonly bookingService: PoojaBookingService,
    private readonly featureFlags: PoojaFeatureFlagsService,
  ) {}

  @Get('pooja-categories')
  listCategories() {
    return this.catalogService.listCategories(true);
  }

  @Post('pooja-categories')
  createCategory(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body() dto: CreatePoojaCategoryDto,
    @Req() req: any,
  ) {
    return this.catalogService.createCategory(dto, admin.id, req?.ip);
  }

  @Patch('pooja-categories/:id')
  updateCategory(
    @Param('id', ParseIntPipe) id: number,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body() dto: UpdatePoojaCategoryDto,
    @Req() req: any,
  ) {
    return this.catalogService.updateCategory(id, dto, admin.id, req?.ip);
  }

  @Get('pooja-templates')
  listTemplates(@Query('categoryId') categoryId?: string) {
    return this.catalogService.listTemplates(
      categoryId ? Number(categoryId) : undefined,
      true,
    );
  }

  @Post('pooja-templates')
  createTemplate(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body() dto: CreatePoojaTemplateDto,
    @Req() req: any,
  ) {
    return this.catalogService.createTemplate(dto, admin.id, req?.ip);
  }

  @Patch('pooja-templates/:id')
  updateTemplate(
    @Param('id', ParseIntPipe) id: number,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body() dto: UpdatePoojaTemplateDto,
    @Req() req: any,
  ) {
    return this.catalogService.updateTemplate(id, dto, admin.id, req?.ip);
  }

  @Get('pooja-services')
  listAllServices(
    @Query('status') status?: string,
    @Query('templeId') templeId?: string,
    @Query('categoryId') categoryId?: string,
  ) {
    return this.bookingService.adminListServices({
      status,
      templeId: templeId ? Number(templeId) : undefined,
      categoryId: categoryId ? Number(categoryId) : undefined,
    });
  }

  @Patch('pooja-services/:id/moderate')
  moderateService(
    @Param('id', ParseIntPipe) id: number,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body() dto: AdminModerateServiceDto,
    @Req() req: any,
  ) {
    return this.bookingService.adminModerateService(id, admin.id, dto, req?.ip);
  }

  @Get('pooja-bookings')
  listAllBookings(
    @Query('status') status?: string,
    @Query('templeId') templeId?: string,
    @Query('search') search?: string,
  ) {
    return this.bookingService.adminListBookings({
      status,
      templeId: templeId ? Number(templeId) : undefined,
      search,
    });
  }

  @Get('pooja-bookings/:id/audit-history')
  getBookingAuditHistory(@Param('id', ParseIntPipe) id: number) {
    return this.bookingService.adminGetBookingAuditHistory(id);
  }

  @Get('pooja-feature-flags')
  getFeatureFlags() {
    return this.featureFlags.getFlags();
  }

  @Patch('pooja-feature-flags')
  updateFeatureFlags(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body() dto: UpdatePoojaFeatureFlagsDto,
    @Req() req: any,
  ) {
    return this.featureFlags.updateFlags(dto, admin.id, req?.ip);
  }
}
