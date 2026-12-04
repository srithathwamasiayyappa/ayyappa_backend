import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { PrismaService } from '../../database/prisma.service';
import { PoojaFeatureFlagsService } from '../pooja-bookings/pooja-feature-flags.service';
import {
  ApprovePaymentDto,
  CreateDisputeDto,
  RejectPaymentDto,
  RequestPaymentInfoDto,
  RequestRefundDto,
  ReviewDisputeDto,
  ReviewRefundDto,
  SubmitPaymentEvidenceDto,
  SubmitRefundEvidenceDto,
} from './dto/pooja-payment.dto';
import { KycVerificationService } from './kyc-verification.service';
import { PrivateDocumentService } from './private-document.service';
import {
  buildUpiPayload,
  TemplePaymentAccountsService,
} from './temple-payment-accounts.service';

const PAYMENT_WINDOW_MINUTES = 30;
const REVIEW_WINDOW_HOURS = 24;

function normalizeTxRef(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

@Injectable()
export class ManualPaymentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly featureFlags: PoojaFeatureFlagsService,
    private readonly accountsService: TemplePaymentAccountsService,
    private readonly kycService: KycVerificationService,
    private readonly privateDocs: PrivateDocumentService,
  ) {}

  // ============================================================================
  // 1. DEVOTEE PAYMENT INSTRUCTIONS & BOUNDED DEADLINE
  // ============================================================================

  async getPaymentInstructions(userId: number, bookingId: number, platform?: string) {
    await this.featureFlags.assertManualPaymentEnabled(platform);

    const booking = await this.prisma.poojaBooking.findUnique({
      where: { id: bookingId },
      include: { temple: true, service: true, slot: true },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.userId !== userId) {
      throw new ForbiddenException('You can only view payment instructions for your own booking');
    }

    if (
      !booking.temple ||
      !['PUBLISHED', 'APPROVED'].includes(booking.temple.status) ||
      !booking.service ||
      booking.service.status !== 'PUBLISHED'
    ) {
      throw new ConflictException('Temple or pooja service is no longer eligible for payment');
    }

    if (['CANCELLED_BY_DEVOTEE', 'REJECTED_BY_TEMPLE', 'COMPLETED', 'EXPIRED'].includes(booking.status)) {
      throw new ConflictException(`Booking in ${booking.status} state cannot accept payment`);
    }

    if (booking.isFreeService) {
      throw new BadRequestException('Free pooja services do not require payment');
    }

    // Enforce purpose-specific KYC before issuing payment instructions
    const kycCheck = await this.kycService.assertEligibleForBooking(
      userId,
      booking.templeId,
      booking.serviceId,
    );

    // Use existing immutable snapshot on booking if already issued, else fetch active APPROVED destination
    let snapshot: any = null;
    if (booking.paymentDestinationSnapshotJson) {
      snapshot = JSON.parse(booking.paymentDestinationSnapshotJson);
    } else {
      snapshot = await this.accountsService.getActiveApprovedDestination(booking.templeId);
      if (!snapshot) {
        throw new ConflictException(
          'This temple does not have an approved payment account configured yet',
        );
      }
    }

    const now = new Date();
    const paymentDeadlineAt =
      booking.paymentDeadlineAt ||
      new Date(now.getTime() + PAYMENT_WINDOW_MINUTES * 60 * 1000);
    const reviewDeadlineAt =
      booking.reviewDeadlineAt ||
      new Date(now.getTime() + REVIEW_WINDOW_HOURS * 60 * 60 * 1000);

    await this.prisma.$transaction(async (tx) => {
      if (!booking.paymentDestinationSnapshotJson) {
        await tx.poojaBooking.update({
          where: { id: booking.id },
          data: {
            paymentAccountVersionId: snapshot.versionId,
            paymentDestinationSnapshotJson: JSON.stringify(snapshot),
            paymentDeadlineAt,
            reviewDeadlineAt,
            kycVerificationId: kycCheck.verificationId,
            ...(booking.status === 'SLOT_HELD' ? { status: 'AWAITING_PAYMENT', holdExpiresAt: null } : {}),
          },
        });
      }

      const existingPayment = await tx.poojaBookingPayment.findUnique({
        where: { bookingId: booking.id },
      });

      if (!existingPayment) {
        const pay = await tx.poojaBookingPayment.create({
          data: {
            bookingId: booking.id,
            userId,
            templeId: booking.templeId,
            expectedAmountInr: booking.totalAmountInr,
            currency: 'INR',
            paymentStatus: 'AWAITING_PAYMENT',
            paymentDestinationVersionId: snapshot.versionId,
            destinationSnapshotJson: JSON.stringify(snapshot),
          },
        });
        await tx.paymentStatusHistory.create({
          data: {
            paymentId: pay.id,
            fromStatus: null,
            toStatus: 'AWAITING_PAYMENT',
            actorUserId: userId,
            actorRole: 'DEVOTEE',
            reason: 'Payment instructions issued with approved destination snapshot',
          },
        });
      }
    });

    const upiQrPayload = snapshot.upiId
      ? buildUpiPayload({
          upiId: snapshot.upiId,
          payeeName: snapshot.upiDisplayName || snapshot.legalEntityName || booking.temple.name,
          amountInr: Number(booking.totalAmountInr),
          bookingReference: booking.bookingReference,
        })
      : null;

    return {
      bookingId: booking.id,
      bookingReference: booking.bookingReference,
      templeName: booking.temple.name,
      templeVerified: booking.temple.isVerified,
      serviceName: booking.serviceNameSnapshot,
      slotDate: booking.bookingDate.toISOString().slice(0, 10),
      slotTimeLabel: booking.slotTimeLabel,
      participantCount: booking.participantCount,
      expectedAmountInr: Number(booking.totalAmountInr),
      currency: 'INR',
      paymentDeadlineAt,
      destination: snapshot,
      upiQrPayload,
      warnings: [
        'Pay only to the verified temple destination displayed above.',
        'Confirm the exact INR amount and beneficiary name before transferring.',
        'Never share banking OTPs, passwords, or UPI PINs.',
        'Uploading payment evidence does not automatically confirm your booking.',
      ],
    };
  }

  // ============================================================================
  // 2. DEVOTEE PAYMENT EVIDENCE SUBMISSION & RESUBMISSION
  // ============================================================================

  async submitPaymentEvidence(
    userId: number,
    bookingId: number,
    dto: SubmitPaymentEvidenceDto,
    platform?: string,
    isResubmission = false,
  ) {
    await this.featureFlags.assertManualPaymentEnabled(platform);

    if (!dto.evidenceConfirmed) {
      throw new BadRequestException('Devotee must confirm the payment evidence belongs to this booking');
    }

    const existingIdem = await this.prisma.bookingPaymentSubmission.findUnique({
      where: { idempotencyKey: dto.idempotencyKey },
    });
    if (existingIdem) {
      if (existingIdem.userId !== userId) {
        throw new ConflictException('Idempotency key conflict');
      }
      return existingIdem;
    }

    const booking = await this.prisma.poojaBooking.findUnique({
      where: { id: bookingId },
      include: { payment: true },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.userId !== userId) {
      throw new ForbiddenException('You can only submit payment evidence for your own booking');
    }

    if (['CANCELLED_BY_DEVOTEE', 'REJECTED_BY_TEMPLE', 'COMPLETED'].includes(booking.status)) {
      throw new ConflictException(`Cannot submit payment evidence for ${booking.status} booking`);
    }

    if (!booking.paymentDestinationSnapshotJson || !booking.payment) {
      throw new ConflictException(
        'Payment instructions with an approved temple destination must be generated before submitting evidence',
      );
    }

    if (booking.payment.paymentStatus === 'VERIFIED') {
      throw new ConflictException('Payment for this booking is already verified');
    }

    await this.kycService.assertEligibleForBooking(
      userId,
      booking.templeId,
      booking.serviceId,
    );

    const normalizedRef = normalizeTxRef(dto.transactionRef);
    if (normalizedRef.length < 4) {
      throw new BadRequestException('Invalid transaction reference / UTR');
    }

    const stored = this.privateDocs.validateAndStoreBase64(
      'payment_evidence',
      dto.evidenceBase64Data,
    );

    const now = new Date();
    const isLateSubmission = Boolean(
      booking.paymentDeadlineAt && now > booking.paymentDeadlineAt,
    );

    const expectedPaise = Math.round(Number(booking.totalAmountInr) * 100);
    const submittedPaise = Math.round(Number(dto.submittedAmountInr) * 100);
    const isAmountMismatch = submittedPaise !== expectedPaise;

    // Duplicate transaction detection across other bookings in same temple & method
    const duplicateSub = await this.prisma.bookingPaymentSubmission.findFirst({
      where: {
        templeId: booking.templeId,
        paymentMethod: dto.paymentMethod,
        normalizedTransactionRef: normalizedRef,
        bookingId: { not: booking.id },
        status: { not: 'REJECTED' },
      },
    });
    const isDuplicateFlag = Boolean(duplicateSub);

    let nextPaymentStatus = 'EVIDENCE_SUBMITTED';
    if (isDuplicateFlag) nextPaymentStatus = 'DUPLICATE_REFERENCE';
    else if (isLateSubmission) nextPaymentStatus = 'LATE_PAYMENT_REVIEW';
    else if (isAmountMismatch) nextPaymentStatus = 'AMOUNT_MISMATCH';

    const submission = await this.prisma.$transaction(async (tx) => {
      const sub = await tx.bookingPaymentSubmission.create({
        data: {
          paymentId: booking.payment!.id,
          bookingId: booking.id,
          userId,
          templeId: booking.templeId,
          idempotencyKey: dto.idempotencyKey,
          paymentMethod: dto.paymentMethod,
          rawTransactionRef: dto.transactionRef.trim(),
          normalizedTransactionRef: normalizedRef,
          submittedAmountInr: dto.submittedAmountInr,
          transferDate: dto.transferDate,
          transferTime: dto.transferTime ?? null,
          payerName: dto.payerName ?? null,
          maskedPayerAccount: dto.maskedPayerAccount ?? null,
          remarks: dto.remarks ?? null,
          evidenceStorageKey: stored.storageKey,
          evidenceFileName: dto.evidenceFileName || stored.storageKey,
          evidenceMimeType: stored.mimeType,
          evidenceSha256: stored.sha256Hash,
          isLateSubmission,
          isAmountMismatch,
          isDuplicateFlag,
          duplicateReason: isDuplicateFlag
            ? 'Transaction reference matches another booking submission'
            : null,
          status: 'SUBMITTED',
        },
      });

      await tx.poojaBookingPayment.update({
        where: { id: booking.payment!.id },
        data: {
          paymentStatus: nextPaymentStatus,
          activeSubmissionId: sub.id,
        },
      });

      await tx.poojaBooking.update({
        where: { id: booking.id },
        data: { paymentStatus: nextPaymentStatus },
      });

      await tx.paymentStatusHistory.create({
        data: {
          paymentId: booking.payment!.id,
          fromStatus: booking.payment!.paymentStatus,
          toStatus: nextPaymentStatus,
          actorUserId: userId,
          actorRole: 'DEVOTEE',
          reason: isResubmission
            ? 'Devotee resubmitted payment evidence'
            : 'Devotee submitted manual payment evidence',
          metadataJson: JSON.stringify({
            submissionId: sub.id,
            isLateSubmission,
            isAmountMismatch,
            isDuplicateFlag,
          }),
        },
      });

      return sub;
    });

    return {
      ...submission,
      paymentStatus: nextPaymentStatus,
      bookingStatus: booking.status, // Never auto-confirmed!
    };
  }

  async getMyPaymentStatus(userId: number, bookingId: number) {
    const booking = await this.prisma.poojaBooking.findUnique({
      where: { id: bookingId },
      include: {
        payment: {
          include: {
            submissions: {
              select: {
                id: true,
                paymentMethod: true,
                rawTransactionRef: true,
                submittedAmountInr: true,
                transferDate: true,
                isLateSubmission: true,
                isAmountMismatch: true,
                isDuplicateFlag: true,
                status: true,
                reviewNotes: true,
                createdAt: true,
              },
              orderBy: { createdAt: 'desc' },
            },
            statusHistory: { orderBy: { createdAt: 'asc' } },
          },
        },
        receipt: true,
      },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.userId !== userId) {
      throw new ForbiddenException('You can only view payment status for your own booking');
    }
    return booking;
  }

  // ============================================================================
  // 3. DHARMAKARTHA RECONCILIATION & ATOMIC FINAL BOOKING CONFIRMATION
  // ============================================================================

  async listTemplePaymentVerifications(templeId: number, status?: string) {
    return this.prisma.poojaBookingPayment.findMany({
      where: {
        templeId,
        ...(status ? { paymentStatus: status } : {}),
      },
      include: {
        booking: {
          select: {
            id: true,
            bookingReference: true,
            serviceNameSnapshot: true,
            bookingDate: true,
            slotTimeLabel: true,
            status: true,
            user: { select: { id: true, fullName: true } },
          },
        },
        submissions: {
          select: {
            id: true,
            paymentMethod: true,
            rawTransactionRef: true,
            submittedAmountInr: true,
            transferDate: true,
            isLateSubmission: true,
            isAmountMismatch: true,
            isDuplicateFlag: true,
            status: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async getTemplePaymentDetail(templeId: number, paymentId: number) {
    const payment = await this.prisma.poojaBookingPayment.findUnique({
      where: { id: paymentId },
      include: {
        booking: {
          include: {
            user: { select: { id: true, fullName: true } },
            service: true,
            slot: true,
          },
        },
        submissions: { orderBy: { createdAt: 'desc' } },
        statusHistory: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!payment || payment.templeId !== templeId) {
      throw new NotFoundException('Temple payment record not found');
    }
    return payment;
  }

  async approvePaymentAndConfirmBooking(
    templeId: number,
    paymentId: number,
    actorUserId: number,
    dto: ApprovePaymentDto,
  ) {
    if (!dto.confirmedFundsReceived) {
      throw new BadRequestException('Verifier must confirm actual funds receipt in temple account');
    }

    const payment = await this.prisma.poojaBookingPayment.findUnique({
      where: { id: paymentId },
      include: {
        booking: { include: { temple: true, service: true, slot: true, user: true } },
        submissions: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!payment || payment.templeId !== templeId) {
      throw new NotFoundException('Temple payment record not found');
    }

    if (payment.paymentStatus === 'VERIFIED') {
      throw new ConflictException('Payment is already verified');
    }

    const activeSub =
      payment.submissions.find((s) => s.id === payment.activeSubmissionId) ||
      payment.submissions[0];
    if (!activeSub) {
      throw new BadRequestException('No payment evidence submission found to verify');
    }

    // Duplicate settlement check across other bookings
    const alreadySettled = await this.prisma.bookingPaymentSubmission.findFirst({
      where: {
        templeId,
        paymentMethod: activeSub.paymentMethod,
        normalizedTransactionRef: activeSub.normalizedTransactionRef,
        status: 'VERIFIED',
        bookingId: { not: payment.bookingId },
      },
    });
    if (alreadySettled) {
      throw new ConflictException(
        'Transaction reference is already settled against another booking',
      );
    }

    const expectedPaise = Math.round(Number(payment.expectedAmountInr) * 100);
    const receivedPaise = Math.round(Number(dto.receivedAmountInr) * 100);
    if (receivedPaise < expectedPaise) {
      throw new BadRequestException(
        `Received amount (${dto.receivedAmountInr}) is less than expected booking total (${Number(payment.expectedAmountInr)})`,
      );
    }

    const booking = payment.booking;
    if (['CANCELLED_BY_DEVOTEE', 'REJECTED_BY_TEMPLE'].includes(booking.status)) {
      throw new ConflictException(`Cannot confirm booking in ${booking.status} state`);
    }

    // Re-evaluate KYC prerequisite
    await this.kycService.assertEligibleForBooking(
      booking.userId,
      booking.templeId,
      booking.serviceId,
    );

    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      // Mark payment VERIFIED
      await tx.bookingPaymentSubmission.update({
        where: { id: activeSub.id },
        data: {
          status: 'VERIFIED',
          reviewedByUserId: actorUserId,
          reviewedAt: now,
          reviewNotes: dto.notes ?? 'Funds reconciled in temple account',
        },
      });

      const updatedPayment = await tx.poojaBookingPayment.update({
        where: { id: payment.id },
        data: {
          paymentStatus: 'VERIFIED',
          verifiedAmountInr: dto.receivedAmountInr,
          verifiedByUserId: actorUserId,
          verifiedAt: now,
          reconciliationRef: dto.reconciliationRef.trim(),
          reconciliationDate: new Date(dto.reconciliationDate),
          verificationMethod: dto.verificationMethod || 'MANUAL_BANK_STATEMENT',
          verificationNotes: dto.notes ?? null,
        },
      });

      await tx.paymentStatusHistory.create({
        data: {
          paymentId: payment.id,
          fromStatus: payment.paymentStatus,
          toStatus: 'VERIFIED',
          actorUserId,
          actorRole: 'DHARMA_KARTHA',
          reason: `Reconciled ref ${dto.reconciliationRef.trim()}`,
        },
      });

      // Check capacity & booking eligibility before confirming
      const slot = await tx.templePoojaSlot.findUnique({ where: { id: booking.slotId } });
      const slotUnavailable =
        !slot ||
        ['BLOCKED', 'CANCELLED', 'COMPLETED'].includes(slot.status) ||
        booking.status === 'EXPIRED' ||
        (slot.confirmedBookings >= slot.bookingCapacity);

      if (slotUnavailable) {
        // Preserve VERIFIED payment without falsely confirming an unavailable slot!
        await tx.poojaBooking.update({
          where: { id: booking.id },
          data: { paymentStatus: 'VERIFIED' },
        });
        await tx.customerNotification.create({
          data: {
            userId: booking.userId,
            title: `Payment Verified — Slot Resolution Needed (${booking.bookingReference})`,
            message:
              'Your payment was verified, but the original slot capacity is no longer available. Temple staff will offer an alternative slot or refund.',
            category: 'pooja',
          },
        });
        return {
          payment: updatedPayment,
          bookingConfirmed: false,
          resolutionRequired: true,
          reason: 'SLOT_CAPACITY_UNAVAILABLE',
        };
      }

      await tx.templePoojaSlot.update({
        where: { id: slot.id },
        data: {
          confirmedBookings: { increment: 1 },
          confirmedParticipants: { increment: booking.participantCount },
        },
      });

      const confirmedBooking = await tx.poojaBooking.update({
        where: { id: booking.id },
        data: {
          status: 'CONFIRMED',
          paymentStatus: 'VERIFIED',
        },
      });

      await tx.poojaBookingStatusHistory.create({
        data: {
          bookingId: booking.id,
          fromStatus: booking.status,
          toStatus: 'CONFIRMED',
          actorUserId,
          actorRole: 'DHARMA_KARTHA',
          reason: `Payment verified (${dto.reconciliationRef.trim()}) and booking confirmed`,
        },
      });

      const maskedRef =
        activeSub.rawTransactionRef.length > 4
          ? `XXXX${activeSub.rawTransactionRef.slice(-4)}`
          : activeSub.rawTransactionRef;

      const receipt = await tx.bookingReceipt.create({
        data: {
          bookingId: booking.id,
          receiptNumber: `SA-RCP-${Date.now()}-${booking.id}`,
          verificationCode: crypto.randomBytes(6).toString('hex').toUpperCase(),
          templeId: booking.templeId,
          templeLegalName: booking.temple.name,
          bookingReference: booking.bookingReference,
          devoteeName: booking.user?.fullName || 'Devotee',
          serviceName: booking.serviceNameSnapshot,
          serviceDate: booking.bookingDate.toISOString().slice(0, 10),
          slotTimeLabel: booking.slotTimeLabel,
          verifiedAmountInr: dto.receivedAmountInr,
          paymentMethod: activeSub.paymentMethod,
          maskedTransactionRef: maskedRef,
          issuedByUserId: actorUserId,
          status: 'ISSUED',
        },
      });

      await tx.customerNotification.create({
        data: {
          userId: booking.userId,
          title: `Booking Confirmed (${booking.bookingReference})`,
          message: `Swamy Saranam! Payment verified and your pooja ${booking.serviceNameSnapshot} is CONFIRMED. Receipt ${receipt.receiptNumber} issued.`,
          category: 'pooja',
        },
      });

      return {
        payment: updatedPayment,
        booking: confirmedBooking,
        receipt,
        bookingConfirmed: true,
        resolutionRequired: false,
      };
    });
  }

  async rejectPayment(
    templeId: number,
    paymentId: number,
    actorUserId: number,
    dto: RejectPaymentDto,
  ) {
    const payment = await this.prisma.poojaBookingPayment.findUnique({
      where: { id: paymentId },
    });
    if (!payment || payment.templeId !== templeId) {
      throw new NotFoundException('Temple payment record not found');
    }
    if (payment.paymentStatus === 'VERIFIED') {
      throw new ConflictException('Cannot reject an already verified payment');
    }

    return this.prisma.$transaction(async (tx) => {
      if (payment.activeSubmissionId) {
        await tx.bookingPaymentSubmission.update({
          where: { id: payment.activeSubmissionId },
          data: {
            status: 'REJECTED',
            reviewedByUserId: actorUserId,
            reviewedAt: new Date(),
            reviewNotes: dto.reason,
          },
        });
      }

      const updated = await tx.poojaBookingPayment.update({
        where: { id: paymentId },
        data: {
          paymentStatus: 'REJECTED',
          verificationNotes: dto.reason,
        },
      });

      await tx.poojaBooking.update({
        where: { id: payment.bookingId },
        data: { paymentStatus: 'REJECTED' },
      });

      await tx.paymentStatusHistory.create({
        data: {
          paymentId,
          fromStatus: payment.paymentStatus,
          toStatus: 'REJECTED',
          actorUserId,
          actorRole: 'DHARMA_KARTHA',
          reason: dto.reason,
        },
      });

      await tx.customerNotification.create({
        data: {
          userId: payment.userId,
          title: 'Payment Verification Declined',
          message: `Your payment submission could not be verified: ${dto.reason}`,
          category: 'pooja',
        },
      });

      return updated;
    });
  }

  async requestPaymentInfo(
    templeId: number,
    paymentId: number,
    actorUserId: number,
    dto: RequestPaymentInfoDto,
  ) {
    const payment = await this.prisma.poojaBookingPayment.findUnique({
      where: { id: paymentId },
    });
    if (!payment || payment.templeId !== templeId) {
      throw new NotFoundException('Temple payment record not found');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.poojaBookingPayment.update({
        where: { id: paymentId },
        data: {
          paymentStatus: 'MORE_INFORMATION_REQUIRED',
          verificationNotes: dto.message,
        },
      });
      await tx.poojaBooking.update({
        where: { id: payment.bookingId },
        data: { paymentStatus: 'MORE_INFORMATION_REQUIRED' },
      });
      await tx.paymentStatusHistory.create({
        data: {
          paymentId,
          fromStatus: payment.paymentStatus,
          toStatus: 'MORE_INFORMATION_REQUIRED',
          actorUserId,
          actorRole: 'DHARMA_KARTHA',
          reason: dto.message,
        },
      });
      await tx.customerNotification.create({
        data: {
          userId: payment.userId,
          title: 'Additional Payment Evidence Requested',
          message: dto.message,
          category: 'pooja',
        },
      });
      return updated;
    });
  }

  // ============================================================================
  // 4. RECEIPTS, REFUNDS & DISPUTES
  // ============================================================================

  async getBookingReceipt(userId: number, bookingId: number, isAdmin = false) {
    const booking = await this.prisma.poojaBooking.findUnique({
      where: { id: bookingId },
      include: { receipt: true },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (!isAdmin && booking.userId !== userId) {
      const membership = await this.prisma.templeMembership.findFirst({
        where: { templeId: booking.templeId, userId, status: 'APPROVED' },
      });
      if (!membership) {
        throw new ForbiddenException('You are not authorized to view this receipt');
      }
    }
    if (!booking.receipt) {
      throw new NotFoundException('Payment receipt has not been issued for this booking');
    }
    return booking.receipt;
  }

  async requestRefund(userId: number, bookingId: number, dto: RequestRefundDto) {
    await this.featureFlags.assertRefundsEnabled();

    const booking = await this.prisma.poojaBooking.findUnique({
      where: { id: bookingId },
      include: { payment: true, refunds: true },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.userId !== userId) {
      throw new ForbiddenException('You can only request a refund for your own booking');
    }
    if (!booking.payment || booking.payment.paymentStatus !== 'VERIFIED') {
      throw new ConflictException('Refunds can only be requested for verified payments');
    }

    const activeRefund = booking.refunds.find(
      (r) => !['REJECTED', 'FAILED'].includes(r.status),
    );
    if (activeRefund) {
      throw new ConflictException('An active refund request already exists for this booking');
    }

    const verifiedPaise = Math.round(Number(booking.payment.verifiedAmountInr || 0) * 100);
    const reqAmount = dto.requestedAmountInr ?? Number(booking.payment.verifiedAmountInr || 0);
    if (Math.round(reqAmount * 100) > verifiedPaise) {
      throw new BadRequestException('Requested refund amount cannot exceed verified payment amount');
    }

    return this.prisma.bookingRefund.create({
      data: {
        bookingId: booking.id,
        paymentId: booking.payment.id,
        userId,
        templeId: booking.templeId,
        refundReference: `SA-REF-${Date.now()}-${booking.id}`,
        requestedAmountInr: reqAmount,
        reason: dto.reason.trim(),
        status: 'REQUESTED',
      },
    });
  }

  async reviewRefund(
    templeId: number,
    refundId: number,
    actorUserId: number,
    dto: ReviewRefundDto,
  ) {
    const refund = await this.prisma.bookingRefund.findUnique({
      where: { id: refundId },
      include: { payment: true },
    });
    if (!refund || refund.templeId !== templeId) {
      throw new NotFoundException('Refund request not found');
    }

    const verifiedPaise = Math.round(Number(refund.payment.verifiedAmountInr || 0) * 100);
    const approvedAmount = dto.approvedAmountInr ?? Number(refund.requestedAmountInr);
    if (Math.round(approvedAmount * 100) > verifiedPaise) {
      throw new BadRequestException('Approved refund cannot exceed verified payment amount');
    }

    if (dto.decision === 'REFUND_VERIFIED' && !dto.refundTransactionRef) {
      throw new BadRequestException('refundTransactionRef is required to mark refund verified');
    }

    const updated = await this.prisma.bookingRefund.update({
      where: { id: refundId },
      data: {
        status: dto.decision,
        approvedAmountInr: approvedAmount,
        ...(dto.decision === 'REFUND_VERIFIED'
          ? {
              refundedAmountInr: approvedAmount,
              refundMethod: dto.refundMethod || refund.refundMethod,
              refundTransactionRef: dto.refundTransactionRef,
              verifiedByUserId: actorUserId,
              verifiedAt: new Date(),
            }
          : {}),
        reviewedByUserId: actorUserId,
        reviewedAt: new Date(),
        reviewNotes: dto.notes,
      },
    });

    if (dto.decision === 'REFUND_VERIFIED') {
      const nextPayStatus =
        Math.round(approvedAmount * 100) < verifiedPaise
          ? 'PARTIALLY_REFUNDED'
          : 'REFUNDED';
      await this.prisma.poojaBookingPayment.update({
        where: { id: refund.paymentId },
        data: { paymentStatus: nextPayStatus },
      });
    }

    return updated;
  }

  async submitRefundEvidence(
    templeId: number,
    refundId: number,
    dto: SubmitRefundEvidenceDto,
  ) {
    const refund = await this.prisma.bookingRefund.findUnique({ where: { id: refundId } });
    if (!refund || refund.templeId !== templeId) {
      throw new NotFoundException('Refund request not found');
    }

    const stored = this.privateDocs.validateAndStoreBase64('refund_evidence', dto.base64Data);

    // Submitting refund evidence moves status to EVIDENCE_SUBMITTED, never auto-verifies!
    return this.prisma.bookingRefund.update({
      where: { id: refundId },
      data: {
        refundTransactionRef: dto.refundTransactionRef.trim(),
        refundMethod: dto.refundMethod,
        evidenceStorageKey: stored.storageKey,
        evidenceSha256: stored.sha256Hash,
        status: 'EVIDENCE_SUBMITTED',
      },
    });
  }

  async createDispute(userId: number, bookingId: number, dto: CreateDisputeDto) {
    const booking = await this.prisma.poojaBooking.findUnique({
      where: { id: bookingId },
      include: { payment: true },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.userId !== userId) {
      throw new ForbiddenException('You can only raise a dispute for your own booking');
    }

    let evidenceStorageKey: string | null = null;
    if (dto.evidenceBase64Data) {
      const stored = this.privateDocs.validateAndStoreBase64(
        'dispute_evidence',
        dto.evidenceBase64Data,
      );
      evidenceStorageKey = stored.storageKey;
    }

    return this.prisma.paymentDispute.create({
      data: {
        bookingId: booking.id,
        paymentId: booking.payment?.id ?? null,
        userId,
        templeId: booking.templeId,
        disputeReference: `SA-DSP-${Date.now()}-${booking.id}`,
        category: dto.category,
        description: dto.description.trim(),
        evidenceStorageKey,
        status: 'OPEN',
      },
    });
  }

  async reviewDispute(
    disputeId: number,
    dto: ReviewDisputeDto,
    actorAdminId?: number,
    templeIdScope?: number,
  ) {
    const dispute = await this.prisma.paymentDispute.findUnique({
      where: { id: disputeId },
    });
    if (!dispute) throw new NotFoundException('Payment dispute not found');
    if (templeIdScope !== undefined && dispute.templeId !== templeIdScope) {
      throw new ForbiddenException('Dispute does not belong to this temple');
    }

    return this.prisma.paymentDispute.update({
      where: { id: disputeId },
      data: {
        status: dto.status,
        resolutionNote: dto.resolutionNote,
        ...(actorAdminId ? { assignedAdminId: actorAdminId } : {}),
        ...(dto.status === 'RESOLVED' || dto.status === 'CLOSED'
          ? { resolvedAt: new Date() }
          : {}),
      },
    });
  }

  // ============================================================================
  // 5. SUPER ADMIN OVERSIGHT
  // ============================================================================

  async adminFinancialOversight() {
    const [payments, refunds, disputes] = await Promise.all([
      this.prisma.poojaBookingPayment.findMany({}),
      this.prisma.bookingRefund.findMany({}),
      this.prisma.paymentDispute.findMany({}),
    ]);

    const sumPaise = (items: any[], field: string, filterFn?: (x: any) => boolean) =>
      items
        .filter((x) => (!filterFn || filterFn(x)) && x[field] !== null && x[field] !== undefined)
        .reduce((acc, x) => acc + Math.round(Number(x[field]) * 100), 0);

    const expectedPaise = sumPaise(payments, 'expectedAmountInr');
    const verifiedPaise = sumPaise(payments, 'verifiedAmountInr', (p) =>
      ['VERIFIED', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(p.paymentStatus),
    );
    const verifiedRefundPaise = sumPaise(
      refunds,
      'refundedAmountInr',
      (r) => r.status === 'REFUND_VERIFIED',
    );

    return {
      totalPayments: payments.length,
      verifiedPaymentsCount: payments.filter((p) => p.paymentStatus === 'VERIFIED').length,
      duplicateFlagsCount: payments.filter((p) => p.paymentStatus === 'DUPLICATE_REFERENCE').length,
      amountMismatchCount: payments.filter((p) => p.paymentStatus === 'AMOUNT_MISMATCH').length,
      expectedBookingValueInr: Number((expectedPaise / 100).toFixed(2)),
      verifiedTemplePaymentAmountInr: Number((verifiedPaise / 100).toFixed(2)),
      verifiedRefundAmountInr: Number((verifiedRefundPaise / 100).toFixed(2)),
      netVerifiedTempleAmountInr: Number(((verifiedPaise - verifiedRefundPaise) / 100).toFixed(2)),
      openDisputesCount: disputes.filter((d) => !['RESOLVED', 'CLOSED'].includes(d.status)).length,
      note: 'Amounts represent direct temple transactions, not platform revenue.',
    };
  }
}
