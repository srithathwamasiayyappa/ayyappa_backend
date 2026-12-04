import {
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
  Res,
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
import { PrismaService } from '../../database/prisma.service';
import {
  CheckInQrDto,
  CreatePrasadamBatchDto,
  CreateProductCategoryDto,
  CreateProductReservationDto,
  CreateStaffScheduleDto,
  CreateSupportTicketDto,
  CreateTempleProductDto,
  CreateTempleReviewDto,
  GenerateAccessPassDto,
  ModerateReviewDto,
  QuoteProductReservationDto,
  RecordInventoryMovementDto,
  RegisterEventDto,
  ReplySupportTicketDto,
  UpdateReservationStatusDto,
  UpdateStaffPermissionsDto,
  UpdateTempleProductDto,
} from './dto/temple-operations.dto';
import { EventsStaffQrService } from './events-staff-qr.service';
import { ProductsInventoryService } from './products-inventory.service';
import { ReviewsSupportReportsService } from './reviews-support-reports.service';

@Controller()
export class PublicOperationsController {
  constructor(
    private readonly productsService: ProductsInventoryService,
    private readonly eventsService: EventsStaffQrService,
    private readonly reviewsService: ReviewsSupportReportsService,
  ) {}

  @Public()
  @Get('product-categories')
  listProductCategories() {
    return this.productsService.listCategories(false);
  }

  @Public()
  @Get('temples/:templeId/products')
  listTempleProducts(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Query('categoryId') categoryId?: string,
    @Query('isPrasadam') isPrasadam?: string,
    @Query('freeOnly') freeOnly?: string,
  ) {
    return this.productsService.listPublicTempleProducts(templeId, {
      categoryId: categoryId ? Number(categoryId) : undefined,
      isPrasadam: isPrasadam !== undefined ? isPrasadam === 'true' : undefined,
      freeOnly: freeOnly === 'true',
    });
  }

  @Public()
  @Get('temple-products/:productId')
  getPublicProductDetail(@Param('productId', ParseIntPipe) productId: number) {
    return this.productsService.getPublicProductDetail(productId);
  }

  @Public()
  @Get('temples/:templeId/events')
  listPublicTempleEvents(@Param('templeId', ParseIntPipe) templeId: number) {
    return this.eventsService.listPublicTempleEvents(templeId);
  }

  @Public()
  @Get('temples/:templeId/reviews')
  listPublicTempleReviews(@Param('templeId', ParseIntPipe) templeId: number) {
    return this.reviewsService.listPublicTempleReviews(templeId);
  }
}

@Controller()
export class DevoteeOperationsController {
  constructor(
    private readonly productsService: ProductsInventoryService,
    private readonly eventsService: EventsStaffQrService,
    private readonly reviewsSupportService: ReviewsSupportReportsService,
  ) {}

  @Post('product-reservations/quote')
  quoteProductReservation(@Body() dto: QuoteProductReservationDto) {
    return this.productsService.quoteReservation(dto);
  }

  @Post('product-reservations')
  createProductReservation(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateProductReservationDto,
  ) {
    return this.productsService.createReservation(user.id, dto);
  }

  @Get('product-reservations/me')
  listMyReservations(@CurrentUser() user: AuthenticatedUser) {
    return this.productsService.listMyReservations(user.id);
  }

  @Post('product-reservations/:id/cancel')
  cancelMyReservation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body('reason') reason?: string,
  ) {
    return this.productsService.cancelMyReservation(
      user.id,
      id,
      reason || 'Cancelled by devotee',
    );
  }

  @Post('events/:eventId/register')
  registerForEvent(
    @CurrentUser() user: AuthenticatedUser,
    @Param('eventId', ParseIntPipe) eventId: number,
    @Body() dto: RegisterEventDto,
  ) {
    return this.eventsService.registerForEvent(user.id, eventId, dto);
  }

  @Get('event-registrations/me')
  listMyEventRegistrations(@CurrentUser() user: AuthenticatedUser) {
    return this.eventsService.listMyEventRegistrations(user.id);
  }

  @Post('event-registrations/:id/cancel')
  cancelEventRegistration(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body('reason') reason?: string,
  ) {
    return this.eventsService.cancelEventRegistration(
      user.id,
      id,
      reason || 'Cancelled by devotee',
    );
  }

  @Post('access-passes')
  generateAccessPass(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: GenerateAccessPassDto,
  ) {
    return this.eventsService.generateOrGetAccessPass(user.id, dto);
  }

  @Get('access-passes/me')
  listMyAccessPasses(@CurrentUser() user: AuthenticatedUser) {
    return this.eventsService.listMyAccessPasses(user.id);
  }

  @Get('users/me/visit-history')
  getMyVisitHistory(@CurrentUser() user: AuthenticatedUser) {
    return this.reviewsSupportService.getMyVisitHistory(user.id);
  }

  @Post('reviews')
  createReview(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateTempleReviewDto,
  ) {
    return this.reviewsSupportService.createReview(user.id, dto);
  }

  @Post('reviews/:id/report')
  reportReview(@Param('id', ParseIntPipe) id: number) {
    return this.reviewsSupportService.reportReview(id);
  }

  @Post('support-tickets')
  createSupportTicket(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateSupportTicketDto,
  ) {
    return this.reviewsSupportService.createSupportTicket(user.id, dto);
  }

  @Get('support-tickets/me')
  listMySupportTickets(@CurrentUser() user: AuthenticatedUser) {
    return this.reviewsSupportService.listMyTickets(user.id);
  }

  @Post('support-tickets/:id/reply')
  replySupportTicket(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReplySupportTicketDto,
  ) {
    return this.reviewsSupportService.replyToTicketAsDevotee(user.id, id, dto);
  }
}

@Controller('dharma-kartha/temples/:templeId')
@Roles('DHARMA_KARTHA')
@UseGuards(TempleOwnershipGuard)
export class DharmaKarthaOperationsController {
  constructor(
    private readonly productsService: ProductsInventoryService,
    private readonly eventsService: EventsStaffQrService,
    private readonly reviewsSupportService: ReviewsSupportReportsService,
  ) {}

  @Get('products')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR', 'INVENTORY_OPERATOR', 'VIEWER')
  listProducts(@Param('templeId', ParseIntPipe) templeId: number) {
    return this.productsService.listTempleProducts(templeId);
  }

  @Post('products')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR', 'INVENTORY_OPERATOR')
  createProduct(
    @Param('templeId', ParseIntPipe) templeId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateTempleProductDto,
  ) {
    return this.productsService.createTempleProduct(templeId, user.id, dto);
  }

  @Patch('products/:productId')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EDITOR', 'INVENTORY_OPERATOR')
  updateProduct(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('productId', ParseIntPipe) productId: number,
    @Body() dto: UpdateTempleProductDto,
  ) {
    return this.productsService.updateTempleProduct(templeId, productId, dto);
  }

  @Delete('products/:productId')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  deleteOrArchiveProduct(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('productId', ParseIntPipe) productId: number,
  ) {
    return this.productsService.deleteOrArchiveProduct(templeId, productId);
  }

  @Post('products/:productId/batches')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'INVENTORY_OPERATOR')
  createPrasadamBatch(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('productId', ParseIntPipe) productId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePrasadamBatchDto,
  ) {
    return this.productsService.createPrasadamBatch(templeId, productId, user.id, dto);
  }

  @Post('products/:productId/inventory-movement')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'INVENTORY_OPERATOR')
  recordInventoryMovement(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('productId', ParseIntPipe) productId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RecordInventoryMovementDto,
  ) {
    return this.productsService.recordInventoryMovement(templeId, productId, user.id, dto);
  }

  @Get('inventory')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'INVENTORY_OPERATOR', 'VIEWER')
  getInventory(@Param('templeId', ParseIntPipe) templeId: number) {
    return this.productsService.listInventoryAndMovements(templeId);
  }

  @Get('product-reservations')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'INVENTORY_OPERATOR', 'VIEWER')
  listProductReservations(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Query('status') status?: string,
  ) {
    return this.productsService.listTempleReservations(templeId, status);
  }

  @Patch('product-reservations/:reservationId')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'INVENTORY_OPERATOR', 'CHECKIN_OPERATOR')
  updateProductReservation(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('reservationId', ParseIntPipe) reservationId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateReservationStatusDto,
  ) {
    return this.productsService.updateReservationStatus(
      templeId,
      reservationId,
      user.id,
      dto,
    );
  }

  @Get('event-registrations')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'EVENT_COORDINATOR', 'VIEWER')
  listEventRegistrations(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Query('eventId') eventId?: string,
  ) {
    return this.eventsService.listTempleEventRegistrations(
      templeId,
      eventId ? Number(eventId) : undefined,
    );
  }

  @Get('staff')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'VIEWER')
  listStaff(@Param('templeId', ParseIntPipe) templeId: number) {
    return this.eventsService.listTempleStaff(templeId);
  }

  @Patch('staff/:membershipId')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  updateStaffPermissions(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('membershipId', ParseIntPipe) membershipId: number,
    @Req() req: any,
    @Body() dto: UpdateStaffPermissionsDto,
  ) {
    return this.eventsService.updateStaffPermissions(
      templeId,
      membershipId,
      req?.templeMembership?.role || 'ADMINISTRATOR',
      dto,
    );
  }

  @Get('staff-schedules')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'PRIEST', 'VIEWER')
  listStaffSchedules(@Param('templeId', ParseIntPipe) templeId: number) {
    return this.eventsService.listStaffSchedules(templeId);
  }

  @Post('staff-schedules')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  createStaffSchedule(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Body() dto: CreateStaffScheduleDto,
  ) {
    return this.eventsService.createStaffSchedule(templeId, dto);
  }

  @Post('check-in')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'CHECKIN_OPERATOR', 'PRIEST')
  checkInQr(
    @Param('templeId', ParseIntPipe) templeId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CheckInQrDto,
  ) {
    return this.eventsService.scanAndCheckIn(templeId, user.id, dto);
  }

  @Get('support-tickets')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'SUPPORT_OPERATOR', 'VIEWER')
  listTempleTickets(@Param('templeId', ParseIntPipe) templeId: number) {
    return this.reviewsSupportService.listTempleTickets(templeId);
  }

  @Post('support-tickets/:ticketId/reply')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'SUPPORT_OPERATOR')
  replyTempleTicket(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('ticketId', ParseIntPipe) ticketId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ReplySupportTicketDto,
  ) {
    return this.reviewsSupportService.replyToTempleTicket(templeId, ticketId, user.id, dto);
  }

  @Get('reports/operations')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'VIEWER')
  getOperationsReport(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.reviewsSupportService.getTempleOperationsReport(templeId, fromDate, toDate);
  }

  @Get('reports/bookings.csv')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  async exportBookingsCsv(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Res() res: any,
  ) {
    const csv = await this.reviewsSupportService.exportTempleBookingsCsv(templeId);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="temple-${templeId}-bookings.csv"`,
    );
    return res.send(csv);
  }

  @Get('reports/detail')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'VIEWER')
  getDetailedReport(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Query('type') type?: string,
    @Query('preset') preset?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    return this.reviewsSupportService.getDetailedTempleReport(templeId, type, preset, fromDate, toDate);
  }

  @Get('reports/export.csv')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  async exportDetailedReportCsv(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Res() res: any,
    @Query('type') type?: string,
    @Query('preset') preset?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    const csv = await this.reviewsSupportService.exportTempleReportCsv(templeId, type, preset, fromDate, toDate);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="temple-${templeId}-${type || 'bookings'}.csv"`,
    );
    return res.send(csv);
  }

  @Get('reports/export.pdf')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  async exportDetailedReportPdf(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Res() res: any,
    @Query('type') type?: string,
    @Query('preset') preset?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    const pdfBuffer = await this.reviewsSupportService.exportTempleReportPdf(templeId, type, preset, fromDate, toDate);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="temple-${templeId}-${type || 'bookings'}.pdf"`,
    );
    return res.send(pdfBuffer);
  }
}

@Controller('admin')
@AdminOnly()
export class AdminOperationsController {
  constructor(
    private readonly productsService: ProductsInventoryService,
    private readonly reviewsSupportService: ReviewsSupportReportsService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('product-categories')
  listProductCategories() {
    return this.productsService.listCategories(true);
  }

  @Post('product-categories')
  createProductCategory(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body() dto: CreateProductCategoryDto,
    @Req() req: any,
  ) {
    return this.productsService.createCategory(dto, admin.id, req?.ip);
  }

  @Get('temple-products')
  listAllTempleProducts(@Query('status') status?: string) {
    return this.prisma.templeProduct.findMany({
      where: status ? { status } : {},
      include: { category: true },
      orderBy: { updatedAt: 'desc' },
      take: 200,
    });
  }

  @Patch('temple-products/:id/moderate')
  moderateProduct(
    @Param('id', ParseIntPipe) id: number,
    @Body('status') status: string,
  ) {
    return this.prisma.templeProduct.update({
      where: { id },
      data: { status },
    });
  }

  @Get('product-reservations')
  listAllReservations() {
    return this.prisma.productReservation.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  @Get('event-registrations')
  listAllEventRegistrations() {
    return this.prisma.templeEventRegistration.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  @Get('check-ins')
  listAllCheckIns() {
    return this.prisma.templeAccessPass.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  @Get('reviews')
  listAllReviews(@Query('status') status?: string) {
    return this.prisma.templeReview.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  @Patch('reviews/:id/moderate')
  moderateReview(
    @Param('id', ParseIntPipe) id: number,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body() dto: ModerateReviewDto,
  ) {
    return this.reviewsSupportService.adminModerateReview(id, admin.id, dto);
  }

  @Get('platform-analytics')
  getPlatformAnalytics() {
    return this.reviewsSupportService.getAdminPlatformAnalytics();
  }

  @Get('reports/export.csv')
  async exportPlatformReportCsv(@Res() res: any) {
    const csv = await this.reviewsSupportService.exportAdminPlatformReportCsv();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="platform-operations-report.csv"');
    return res.send(csv);
  }

  @Get('reports/export.pdf')
  async exportPlatformReportPdf(@Res() res: any) {
    const pdfBuffer = await this.reviewsSupportService.exportAdminPlatformReportPdf();
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="platform-operations-report.pdf"');
    return res.send(pdfBuffer);
  }
}
