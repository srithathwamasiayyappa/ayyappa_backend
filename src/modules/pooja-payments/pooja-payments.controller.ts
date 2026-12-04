import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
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
  AdminReviewKycDto,
  AdminReviewPaymentAccountDto,
  ApprovePaymentDto,
  CreateDisputeDto,
  CreateOrUpdatePaymentAccountDto,
  CreateVerificationPolicyDto,
  RejectPaymentDto,
  RequestPaymentInfoDto,
  RequestRefundDto,
  ReviewDisputeDto,
  ReviewRefundDto,
  SubmitPaymentAccountDto,
  SubmitPaymentEvidenceDto,
  SubmitRefundEvidenceDto,
  UploadKycDocumentDto,
  UploadPaymentAccountDocDto,
  UpsertKycVerificationDto,
} from './dto/pooja-payment.dto';
import { KycVerificationService } from './kyc-verification.service';
import { ManualPaymentService } from './manual-payment.service';
import { TemplePaymentAccountsService } from './temple-payment-accounts.service';

@Controller('users/me/verification')
export class DevoteeKycController {
  constructor(private readonly kycService: KycVerificationService) {}

  @Get()
  getMyVerification(
    @CurrentUser() user: AuthenticatedUser,
    @Query('templeId') templeId?: string,
    @Query('serviceId') serviceId?: string,
  ) {
    return this.kycService.getMyVerificationStatus(
      user.id,
      templeId ? Number(templeId) : undefined,
      serviceId ? Number(serviceId) : undefined,
    );
  }

  @Post()
  upsertMyVerification(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpsertKycVerificationDto,
  ) {
    return this.kycService.upsertMyVerification(user.id, dto);
  }

  @Post('documents')
  uploadMyDocument(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UploadKycDocumentDto,
  ) {
    return this.kycService.uploadMyDocument(user.id, dto);
  }

  @Get('documents/:docId')
  async downloadMyDocument(
    @CurrentUser() user: AuthenticatedUser,
    @Param('docId', ParseIntPipe) docId: number,
    @Req() req: any,
    @Res() res: any,
  ) {
    const file = await this.kycService.readOwnDocument(user.id, docId, req?.ip);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${file.fileName}"`);
    return res.send(file.buffer);
  }

  @Post('submit')
  submitMyVerification(
    @CurrentUser() user: AuthenticatedUser,
    @Query('templeId') templeId?: string,
    @Query('serviceId') serviceId?: string,
  ) {
    return this.kycService.submitMyVerification(
      user.id,
      templeId ? Number(templeId) : undefined,
      serviceId ? Number(serviceId) : undefined,
    );
  }
}

@Controller('bookings')
export class DevoteeBookingPaymentController {
  constructor(private readonly paymentService: ManualPaymentService) {}

  @Get(':bookingId/payment-instructions')
  getPaymentInstructions(
    @CurrentUser() user: AuthenticatedUser,
    @Param('bookingId', ParseIntPipe) bookingId: number,
    @Query('platform') platform?: string,
  ) {
    return this.paymentService.getPaymentInstructions(user.id, bookingId, platform);
  }

  @Get(':bookingId/payment-status')
  getPaymentStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('bookingId', ParseIntPipe) bookingId: number,
  ) {
    return this.paymentService.getMyPaymentStatus(user.id, bookingId);
  }

  @Post(':bookingId/payment-evidence')
  submitPaymentEvidence(
    @CurrentUser() user: AuthenticatedUser,
    @Param('bookingId', ParseIntPipe) bookingId: number,
    @Body() dto: SubmitPaymentEvidenceDto,
    @Query('platform') platform?: string,
  ) {
    return this.paymentService.submitPaymentEvidence(
      user.id,
      bookingId,
      dto,
      platform,
      false,
    );
  }

  @Post(':bookingId/payment-resubmission')
  resubmitPaymentEvidence(
    @CurrentUser() user: AuthenticatedUser,
    @Param('bookingId', ParseIntPipe) bookingId: number,
    @Body() dto: SubmitPaymentEvidenceDto,
    @Query('platform') platform?: string,
  ) {
    return this.paymentService.submitPaymentEvidence(
      user.id,
      bookingId,
      dto,
      platform,
      true,
    );
  }

  @Get(':bookingId/receipt')
  getReceipt(
    @CurrentUser() user: AuthenticatedUser,
    @Param('bookingId', ParseIntPipe) bookingId: number,
  ) {
    return this.paymentService.getBookingReceipt(user.id, bookingId, false);
  }

  @Post(':bookingId/refund-request')
  requestRefund(
    @CurrentUser() user: AuthenticatedUser,
    @Param('bookingId', ParseIntPipe) bookingId: number,
    @Body() dto: RequestRefundDto,
  ) {
    return this.paymentService.requestRefund(user.id, bookingId, dto);
  }

  @Post(':bookingId/disputes')
  createDispute(
    @CurrentUser() user: AuthenticatedUser,
    @Param('bookingId', ParseIntPipe) bookingId: number,
    @Body() dto: CreateDisputeDto,
  ) {
    return this.paymentService.createDispute(user.id, bookingId, dto);
  }
}

@Controller('dharma-kartha/temples/:templeId')
@Roles('DHARMA_KARTHA')
@UseGuards(TempleOwnershipGuard)
export class DharmaKarthaPaymentController {
  constructor(
    private readonly accountsService: TemplePaymentAccountsService,
    private readonly paymentService: ManualPaymentService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('payment-accounts')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'VIEWER')
  listPaymentAccounts(@Param('templeId', ParseIntPipe) templeId: number) {
    return this.accountsService.listTempleAccounts(templeId);
  }

  @Post('payment-accounts')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  createPaymentAccount(
    @Param('templeId', ParseIntPipe) templeId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateOrUpdatePaymentAccountDto,
  ) {
    return this.accountsService.createOrDraftAccount(templeId, user.id, dto);
  }

  @Post('payment-accounts/:accountId/change-request')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  requestAccountChange(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('accountId', ParseIntPipe) accountId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateOrUpdatePaymentAccountDto,
  ) {
    return this.accountsService.requestAccountChange(templeId, accountId, user.id, dto);
  }

  @Post('payment-accounts/:accountId/documents')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  uploadAccountDoc(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('accountId', ParseIntPipe) accountId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UploadPaymentAccountDocDto,
  ) {
    return this.accountsService.uploadSupportingDocument(templeId, accountId, user.id, dto);
  }

  @Post('payment-accounts/:accountId/submit')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  submitAccountForApproval(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('accountId', ParseIntPipe) accountId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SubmitPaymentAccountDto,
  ) {
    return this.accountsService.submitForApproval(templeId, accountId, user.id, dto);
  }

  @Get('payment-verifications')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'VIEWER')
  listPaymentVerifications(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Query('status') status?: string,
  ) {
    return this.paymentService.listTemplePaymentVerifications(templeId, status);
  }

  @Get('payment-verifications/:paymentId')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'VIEWER')
  getPaymentDetail(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('paymentId', ParseIntPipe) paymentId: number,
  ) {
    return this.paymentService.getTemplePaymentDetail(templeId, paymentId);
  }

  @Post('payment-verifications/:paymentId/approve')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  approvePayment(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('paymentId', ParseIntPipe) paymentId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ApprovePaymentDto,
  ) {
    return this.paymentService.approvePaymentAndConfirmBooking(
      templeId,
      paymentId,
      user.id,
      dto,
    );
  }

  @Post('payment-verifications/:paymentId/reject')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  rejectPayment(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('paymentId', ParseIntPipe) paymentId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RejectPaymentDto,
  ) {
    return this.paymentService.rejectPayment(templeId, paymentId, user.id, dto);
  }

  @Post('payment-verifications/:paymentId/request-information')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  requestPaymentInfo(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('paymentId', ParseIntPipe) paymentId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RequestPaymentInfoDto,
  ) {
    return this.paymentService.requestPaymentInfo(templeId, paymentId, user.id, dto);
  }

  @Get('refunds')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'VIEWER')
  listTempleRefunds(@Param('templeId', ParseIntPipe) templeId: number) {
    return this.prisma.bookingRefund.findMany({
      where: { templeId },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Post('refunds/:refundId/review')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  reviewRefund(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('refundId', ParseIntPipe) refundId: number,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ReviewRefundDto,
  ) {
    return this.paymentService.reviewRefund(templeId, refundId, user.id, dto);
  }

  @Post('refunds/:refundId/evidence')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  submitRefundEvidence(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('refundId', ParseIntPipe) refundId: number,
    @Body() dto: SubmitRefundEvidenceDto,
  ) {
    return this.paymentService.submitRefundEvidence(templeId, refundId, dto);
  }

  @Get('disputes')
  @TempleAccess('OWNER', 'ADMINISTRATOR', 'VIEWER')
  listTempleDisputes(@Param('templeId', ParseIntPipe) templeId: number) {
    return this.prisma.paymentDispute.findMany({
      where: { templeId },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Post('disputes/:disputeId/review')
  @TempleAccess('OWNER', 'ADMINISTRATOR')
  reviewDispute(
    @Param('templeId', ParseIntPipe) templeId: number,
    @Param('disputeId', ParseIntPipe) disputeId: number,
    @Body() dto: ReviewDisputeDto,
  ) {
    return this.paymentService.reviewDispute(disputeId, dto, undefined, templeId);
  }
}

@Controller('admin')
@AdminOnly()
export class AdminPaymentController {
  constructor(
    private readonly accountsService: TemplePaymentAccountsService,
    private readonly kycService: KycVerificationService,
    private readonly paymentService: ManualPaymentService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('temple-payment-accounts')
  listPaymentAccounts(@Query('status') status?: string) {
    return this.accountsService.adminListAccounts(status);
  }

  @Post('temple-payment-accounts/:id/review')
  reviewPaymentAccount(
    @Param('id', ParseIntPipe) id: number,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body() dto: AdminReviewPaymentAccountDto,
    @Req() req: any,
  ) {
    return this.accountsService.adminReviewAccount(id, admin.id, dto, req?.ip);
  }

  @Get('temple-payment-accounts/documents/:docId')
  async downloadAccountDoc(
    @Param('docId', ParseIntPipe) docId: number,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: any,
    @Res() res: any,
  ) {
    const file = await this.accountsService.readAccountDocumentForAdmin(
      docId,
      admin.id,
      req?.ip,
    );
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${file.fileName}"`);
    return res.send(file.buffer);
  }

  @Post('verification-policies')
  createVerificationPolicy(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body() dto: CreateVerificationPolicyDto,
    @Req() req: any,
  ) {
    return this.kycService.createPolicy(dto, admin.id, req?.ip);
  }

  @Get('identity-verifications')
  listIdentityVerifications(@Query('status') status?: string) {
    return this.kycService.adminListVerifications(status);
  }

  @Post('identity-verifications/:id/review')
  reviewIdentityVerification(
    @Param('id', ParseIntPipe) id: number,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body() dto: AdminReviewKycDto,
    @Req() req: any,
  ) {
    return this.kycService.adminReviewVerification(id, admin.id, dto, req?.ip);
  }

  @Get('identity-verifications/documents/:docId')
  async downloadKycDoc(
    @Param('docId', ParseIntPipe) docId: number,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Req() req: any,
    @Res() res: any,
  ) {
    const file = await this.kycService.readDocumentAsAdmin(admin.id, docId, req?.ip);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${file.fileName}"`);
    return res.send(file.buffer);
  }

  @Get('payment-verifications')
  listAllPayments(@Query('status') status?: string) {
    return this.prisma.poojaBookingPayment.findMany({
      where: status ? { paymentStatus: status } : {},
      include: {
        booking: { select: { bookingReference: true, serviceNameSnapshot: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: 200,
    });
  }

  @Get('refunds')
  listAllRefunds(@Query('status') status?: string) {
    return this.prisma.bookingRefund.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  @Get('payment-disputes')
  listAllDisputes(@Query('status') status?: string) {
    return this.prisma.paymentDispute.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  @Post('payment-disputes/:id/review')
  reviewDispute(
    @Param('id', ParseIntPipe) id: number,
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body() dto: ReviewDisputeDto,
  ) {
    return this.paymentService.reviewDispute(id, dto, admin.id);
  }

  @Get('financial-oversight')
  getFinancialOversight() {
    return this.paymentService.adminFinancialOversight();
  }
}

@Controller('verification-policies')
export class PublicVerificationPolicyController {
  constructor(private readonly kycService: KycVerificationService) {}

  @Public()
  @Get('effective')
  getEffectivePolicy(
    @Query('templeId') templeId?: string,
    @Query('serviceId') serviceId?: string,
  ) {
    return this.kycService.getEffectivePolicy(
      templeId ? Number(templeId) : undefined,
      serviceId ? Number(serviceId) : undefined,
    );
  }
}
