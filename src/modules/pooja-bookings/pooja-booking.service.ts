import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import {
  AdminModerateServiceDto,
  CancelBookingDto,
  CreatePoojaBookingDto,
  DharmaKarthaApproveBookingDto,
  DharmaKarthaAssignStaffDto,
  DharmaKarthaCompleteBookingDto,
  DharmaKarthaRejectBookingDto,
  HoldSlotDto,
  QuoteBookingDto,
  RescheduleBookingDto,
} from './dto/pooja-booking.dto';
import { PoojaFeatureFlagsService } from './pooja-feature-flags.service';

export interface ComputedPricingBreakdown {
  pricingModel: string;
  participantCount: number;
  basePriceInr: number;
  additionalChargesInr: number;
  discountInr: number;
  taxInr: number;
  totalAmountInr: number;
  basePaise: number;
  additionalPaise: number;
  discountPaise: number;
  taxPaise: number;
  totalPaise: number;
  currency: 'INR';
  isFreeService: boolean;
}

const ACTIVE_SLOT_HOLD_MINUTES = 10;

export const ALLOWED_BOOKING_TRANSITIONS: Record<string, string[]> = {
  SLOT_HELD: [
    'REQUEST_SUBMITTED',
    'AWAITING_PAYMENT',
    'CONFIRMED',
    'CANCELLED_BY_DEVOTEE',
    'EXPIRED',
  ],
  REQUEST_SUBMITTED: [
    'AWAITING_PAYMENT',
    'CONFIRMED',
    'REJECTED_BY_TEMPLE',
    'CANCELLED_BY_DEVOTEE',
    'RESCHEDULED',
  ],
  AWAITING_PAYMENT: [
    'CONFIRMED',
    'REJECTED_BY_TEMPLE',
    'CANCELLED_BY_DEVOTEE',
    'RESCHEDULED',
    'EXPIRED',
  ],
  CONFIRMED: ['COMPLETED', 'CANCELLED_BY_DEVOTEE', 'RESCHEDULED'],
  RESCHEDULED: ['REQUEST_SUBMITTED', 'AWAITING_PAYMENT', 'CONFIRMED'],
  REJECTED_BY_TEMPLE: [],
  CANCELLED_BY_DEVOTEE: [],
  COMPLETED: [],
  EXPIRED: [],
};

@Injectable()
export class PoojaBookingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly featureFlags: PoojaFeatureFlagsService,
  ) {}

  // ============================================================================
  // DETERMINISTIC SERVER-SIDE PRICING ENGINE (INTEGER PAISE)
  // ============================================================================

  calculatePricing(
    service: {
      pricingModel: string;
      basePriceInr: any;
      additionalChargesInr: any;
      taxRatePercent: any;
    },
    schedule: { specialPriceInr?: any } | null | undefined,
    participantCount: number,
  ): ComputedPricingBreakdown {
    const model = service.pricingModel || 'FIXED';
    if (model === 'FREE') {
      return {
        pricingModel: 'FREE',
        participantCount,
        basePriceInr: 0,
        additionalChargesInr: 0,
        discountInr: 0,
        taxInr: 0,
        totalAmountInr: 0,
        basePaise: 0,
        additionalPaise: 0,
        discountPaise: 0,
        taxPaise: 0,
        totalPaise: 0,
        currency: 'INR',
        isFreeService: true,
      };
    }

    const effectiveUnitInr =
      schedule && schedule.specialPriceInr !== null && schedule.specialPriceInr !== undefined
        ? Number(schedule.specialPriceInr)
        : Number(service.basePriceInr);
    const unitPaise = Math.max(0, Math.round(effectiveUnitInr * 100));

    let basePaise = unitPaise;
    if (model === 'PER_PARTICIPANT') {
      basePaise = unitPaise * participantCount;
    }

    const additionalPaise = Math.max(
      0,
      Math.round(Number(service.additionalChargesInr || 0) * 100),
    );
    const discountPaise = 0;
    const subtotalPaise = Math.max(0, basePaise + additionalPaise - discountPaise);

    const taxRateBps = Math.max(
      0,
      Math.round(Number(service.taxRatePercent || 0) * 100),
    );
    const taxPaise = Math.round((subtotalPaise * taxRateBps) / 10000);
    const totalPaise = subtotalPaise + taxPaise;

    return {
      pricingModel: model,
      participantCount,
      basePriceInr: Number((basePaise / 100).toFixed(2)),
      additionalChargesInr: Number((additionalPaise / 100).toFixed(2)),
      discountInr: 0,
      taxInr: Number((taxPaise / 100).toFixed(2)),
      totalAmountInr: Number((totalPaise / 100).toFixed(2)),
      basePaise,
      additionalPaise,
      discountPaise,
      taxPaise,
      totalPaise,
      currency: 'INR',
      isFreeService: totalPaise === 0,
    };
  }

  // ============================================================================
  // QUOTE, HOLD & CREATE BOOKING
  // ============================================================================

  async quoteBooking(dto: QuoteBookingDto) {
    await this.featureFlags.assertBookingEnabled();
    const { service, slot } = await this.validateBookableSlot(
      dto.templeId,
      dto.serviceId,
      dto.slotId,
      dto.participantCount,
    );

    const pricing = this.calculatePricing(service, slot.schedule, dto.participantCount);
    return {
      templeId: dto.templeId,
      serviceId: dto.serviceId,
      slotId: dto.slotId,
      serviceName: service.name,
      slotDate: slot.slotDate.toISOString().slice(0, 10),
      slotTimeLabel: `${slot.startTime} - ${slot.endTime}`,
      requiresApproval: service.requiresApproval,
      requiresGotram: service.requiresGotram,
      requiresNakshatram: service.requiresNakshatram,
      ...pricing,
    };
  }

  async holdSlot(userId: number, dto: HoldSlotDto) {
    await this.featureFlags.assertSlotHoldEnabled();
    const idempotencyKey =
      dto.idempotencyKey || `hold-${userId}-${dto.slotId}-${Date.now()}`;

    const existing = await this.prisma.poojaBooking.findUnique({
      where: { idempotencyKey },
    });
    if (existing) {
      if (existing.userId !== userId) {
        throw new ConflictException('Idempotency key conflict');
      }
      return existing;
    }

    const { service, slot } = await this.validateBookableSlot(
      dto.templeId,
      dto.serviceId,
      dto.slotId,
      dto.participantCount,
    );
    const pricing = this.calculatePricing(service, slot.schedule, dto.participantCount);
    const holdExpiresAt = new Date(Date.now() + ACTIVE_SLOT_HOLD_MINUTES * 60 * 1000);
    const bookingReference = this.generateBookingReference();

    return this.prisma.$transaction(async (tx) => {
      await this.releaseExpiredHoldsOnSlot(tx, slot.id);

      const freshSlot = await tx.templePoojaSlot.findUnique({ where: { id: slot.id } });
      if (!freshSlot) throw new NotFoundException('Slot not found');

      const reserved = await tx.templePoojaSlot.updateMany({
        where: {
          id: freshSlot.id,
          status: { in: ['AVAILABLE', 'LIMITED'] },
          reservedBookings: { lte: freshSlot.bookingCapacity - 1 },
          reservedParticipants: {
            lte: freshSlot.participantCapacity - dto.participantCount,
          },
        },
        data: {
          reservedBookings: { increment: 1 },
          reservedParticipants: { increment: dto.participantCount },
        },
      });

      if (reserved.count === 0) {
        throw new ConflictException('Selected pooja slot is no longer available');
      }

      await this.refreshSlotStatus(tx, freshSlot.id);

      const booking = await tx.poojaBooking.create({
        data: {
          bookingReference,
          idempotencyKey,
          userId,
          templeId: dto.templeId,
          serviceId: dto.serviceId,
          slotId: freshSlot.id,
          bookingDate: freshSlot.slotDate,
          slotTimeLabel: `${freshSlot.startTime} - ${freshSlot.endTime}`,
          participantCount: dto.participantCount,
          pricingModel: pricing.pricingModel,
          serviceNameSnapshot: service.name,
          basePriceInr: pricing.basePriceInr,
          additionalChargesInr: pricing.additionalChargesInr,
          discountInr: pricing.discountInr,
          taxInr: pricing.taxInr,
          totalAmountInr: pricing.totalAmountInr,
          currency: 'INR',
          isFreeService: pricing.isFreeService,
          status: 'SLOT_HELD',
          paymentStatus: pricing.isFreeService ? 'NOT_REQUIRED' : 'UNPAID_PENDING_M5',
          holdExpiresAt,
        },
      });

      await tx.poojaBookingStatusHistory.create({
        data: {
          bookingId: booking.id,
          fromStatus: null,
          toStatus: 'SLOT_HELD',
          actorUserId: userId,
          actorRole: 'DEVOTEE',
          reason: 'Temporary slot hold created',
        },
      });

      return booking;
    });
  }

  async createBooking(userId: number, dto: CreatePoojaBookingDto) {
    const flags = await this.featureFlags.assertBookingEnabled();

    if (!dto.termsAccepted) {
      throw new BadRequestException('Booking terms and conditions must be accepted');
    }

    if (dto.participants.length !== dto.participantCount) {
      throw new BadRequestException(
        'participants array length must match participantCount',
      );
    }

    const existingIdem = await this.prisma.poojaBooking.findUnique({
      where: { idempotencyKey: dto.idempotencyKey },
      include: { participants: true, statusHistory: true },
    });
    if (existingIdem) {
      if (existingIdem.userId !== userId) {
        throw new ConflictException('Idempotency key already used');
      }
      return existingIdem;
    }

    const { temple, service, slot } = await this.validateBookableSlot(
      dto.templeId,
      dto.serviceId,
      dto.slotId,
      dto.participantCount,
    );

    // Enforce Gotram / Nakshatram requirements
    if (service.requiresGotram) {
      const missingGotram = dto.participants.some((p) => !p.gotram?.trim());
      if (missingGotram) {
        throw new BadRequestException('Gotram is required for all participants');
      }
    }
    if (service.requiresNakshatram) {
      const missingNakshatram = dto.participants.some((p) => !p.nakshatram?.trim());
      if (missingNakshatram) {
        throw new BadRequestException('Nakshatram is required for all participants');
      }
    }

    const pricing = this.calculatePricing(service, slot.schedule, dto.participantCount);

    if (dto.expectedTotalAmountInr !== undefined) {
      const expectedPaise = Math.round(dto.expectedTotalAmountInr * 100);
      if (expectedPaise !== pricing.totalPaise) {
        throw new ConflictException(
          'Service pricing has changed. Please review the latest quote before booking.',
        );
      }
    }

    // M4 Payment Boundary: Paid bookings NEVER enter CONFIRMED directly in M4.
    let targetStatus: string;
    let paymentStatus: string;

    if (pricing.isFreeService) {
      paymentStatus = 'NOT_REQUIRED';
      targetStatus = service.requiresApproval ? 'REQUEST_SUBMITTED' : 'CONFIRMED';
    } else {
      paymentStatus = 'UNPAID_PENDING_M5';
      // Even when paid booking flag is false, stay in preliminary states
      targetStatus = service.requiresApproval ? 'REQUEST_SUBMITTED' : 'AWAITING_PAYMENT';
      if (!flags.pooja_paid_booking_enabled && targetStatus === 'CONFIRMED') {
        targetStatus = 'AWAITING_PAYMENT';
      }
    }

    const bookingReference = this.generateBookingReference();
    const now = new Date();

    const created = await this.prisma.$transaction(async (tx) => {
      await this.releaseExpiredHoldsOnSlot(tx, slot.id);

      let bookingRecord: any;

      if (dto.holdBookingId) {
        const held = await tx.poojaBooking.findUnique({
          where: { id: dto.holdBookingId },
        });
        if (!held || held.userId !== userId) {
          throw new NotFoundException('Slot hold not found');
        }
        if (held.status !== 'SLOT_HELD') {
          throw new ConflictException(`Slot hold is in ${held.status} state`);
        }
        if (held.slotId !== slot.id || held.serviceId !== service.id) {
          throw new BadRequestException('Slot hold does not match requested service/slot');
        }
        if (held.holdExpiresAt && held.holdExpiresAt < now) {
          throw new ConflictException('Slot hold has expired. Please select the slot again.');
        }

        const participantDelta = dto.participantCount - held.participantCount;
        if (participantDelta > 0) {
          const freshSlot = await tx.templePoojaSlot.findUnique({ where: { id: slot.id } });
          if (
            !freshSlot ||
            freshSlot.reservedParticipants + participantDelta > freshSlot.participantCapacity
          ) {
            throw new ConflictException('Slot does not have enough participant capacity');
          }
          await tx.templePoojaSlot.update({
            where: { id: slot.id },
            data: { reservedParticipants: { increment: participantDelta } },
          });
        } else if (participantDelta < 0) {
          await tx.templePoojaSlot.update({
            where: { id: slot.id },
            data: { reservedParticipants: { decrement: Math.abs(participantDelta) } },
          });
        }

        if (targetStatus === 'CONFIRMED') {
          await tx.templePoojaSlot.update({
            where: { id: slot.id },
            data: {
              confirmedBookings: { increment: 1 },
              confirmedParticipants: { increment: dto.participantCount },
            },
          });
        }

        bookingRecord = await tx.poojaBooking.update({
          where: { id: held.id },
          data: {
            idempotencyKey: dto.idempotencyKey,
            participantCount: dto.participantCount,
            pricingModel: pricing.pricingModel,
            serviceNameSnapshot: service.name,
            basePriceInr: pricing.basePriceInr,
            additionalChargesInr: pricing.additionalChargesInr,
            discountInr: pricing.discountInr,
            taxInr: pricing.taxInr,
            totalAmountInr: pricing.totalAmountInr,
            isFreeService: pricing.isFreeService,
            status: targetStatus,
            paymentStatus,
            holdExpiresAt: null,
            sankalpamNote: dto.sankalpamNote ?? null,
            specialInstructions: dto.specialInstructions ?? null,
            termsAcceptedAt: now,
          },
        });

        await tx.poojaBookingStatusHistory.create({
          data: {
            bookingId: bookingRecord.id,
            fromStatus: 'SLOT_HELD',
            toStatus: targetStatus,
            actorUserId: userId,
            actorRole: 'DEVOTEE',
            reason: 'Devotee submitted booking from slot hold',
          },
        });
      } else {
        const freshSlot = await tx.templePoojaSlot.findUnique({ where: { id: slot.id } });
        if (!freshSlot) throw new NotFoundException('Slot not found');

        const reserved = await tx.templePoojaSlot.updateMany({
          where: {
            id: freshSlot.id,
            status: { in: ['AVAILABLE', 'LIMITED'] },
            reservedBookings: { lte: freshSlot.bookingCapacity - 1 },
            reservedParticipants: {
              lte: freshSlot.participantCapacity - dto.participantCount,
            },
          },
          data: {
            reservedBookings: { increment: 1 },
            reservedParticipants: { increment: dto.participantCount },
            ...(targetStatus === 'CONFIRMED'
              ? {
                  confirmedBookings: { increment: 1 },
                  confirmedParticipants: { increment: dto.participantCount },
                }
              : {}),
          },
        });

        if (reserved.count === 0) {
          throw new ConflictException('Selected pooja slot is no longer available');
        }

        bookingRecord = await tx.poojaBooking.create({
          data: {
            bookingReference,
            idempotencyKey: dto.idempotencyKey,
            userId,
            templeId: dto.templeId,
            serviceId: dto.serviceId,
            slotId: freshSlot.id,
            bookingDate: freshSlot.slotDate,
            slotTimeLabel: `${freshSlot.startTime} - ${freshSlot.endTime}`,
            participantCount: dto.participantCount,
            pricingModel: pricing.pricingModel,
            serviceNameSnapshot: service.name,
            basePriceInr: pricing.basePriceInr,
            additionalChargesInr: pricing.additionalChargesInr,
            discountInr: pricing.discountInr,
            taxInr: pricing.taxInr,
            totalAmountInr: pricing.totalAmountInr,
            currency: 'INR',
            isFreeService: pricing.isFreeService,
            status: targetStatus,
            paymentStatus,
            sankalpamNote: dto.sankalpamNote ?? null,
            specialInstructions: dto.specialInstructions ?? null,
            termsAcceptedAt: now,
          },
        });

        await tx.poojaBookingStatusHistory.create({
          data: {
            bookingId: bookingRecord.id,
            fromStatus: null,
            toStatus: targetStatus,
            actorUserId: userId,
            actorRole: 'DEVOTEE',
            reason: 'Devotee submitted advance pooja booking request',
          },
        });
      }

      await this.refreshSlotStatus(tx, slot.id);

      const hasPrimary = dto.participants.some((p) => p.isPrimary);
      await tx.poojaBookingParticipant.createMany({
        data: dto.participants.map((p, idx) => ({
          bookingId: bookingRecord.id,
          fullName: p.fullName.trim(),
          phoneNumber: p.phoneNumber ?? null,
          email: p.email ?? null,
          gotram: p.gotram ?? null,
          nakshatram: p.nakshatram ?? null,
          rashi: p.rashi ?? null,
          isPrimary: hasPrimary ? Boolean(p.isPrimary) : idx === 0,
        })),
      });

      await tx.customerNotification.create({
        data: {
          userId,
          title: `Pooja Booking ${bookingRecord.bookingReference}`,
          message:
            targetStatus === 'CONFIRMED'
              ? `Your free booking for ${service.name} at ${temple.name} is confirmed.`
              : `Your booking request for ${service.name} at ${temple.name} has been submitted (${targetStatus}).`,
          category: 'pooja',
          linkUrl: `/my-bookings/${bookingRecord.id}`,
        },
      });

      // Notify temple owners/admins
      const owners = await tx.templeMembership.findMany({
        where: {
          templeId: temple.id,
          status: 'APPROVED',
          role: { in: ['OWNER', 'ADMINISTRATOR'] },
        },
        select: { userId: true },
      });
      if (owners.length > 0) {
        await tx.ownerNotification.createMany({
          data: owners.map((o) => ({
            userId: o.userId,
            title: `New Pooja Request: ${service.name}`,
            message: `Booking ${bookingRecord.bookingReference} (${dto.participantCount} participant(s)) for ${bookingRecord.slotTimeLabel} is ${targetStatus}.`,
            type: 'INFO',
            linkUrl: `/dharma-kartha/bookings`,
          })),
        });
      }

      return tx.poojaBooking.findUnique({
        where: { id: bookingRecord.id },
        include: {
          participants: true,
          statusHistory: { orderBy: { createdAt: 'asc' } },
          temple: { select: { id: true, name: true, city: true, state: true } },
          service: { select: { id: true, name: true, deliveryType: true } },
        },
      });
    });

    return created;
  }

  // ============================================================================
  // DEVOTEE BOOKINGS & SELF-SERVICE ACTIONS
  // ============================================================================

  async listMyBookings(userId: number, status?: string) {
    return this.prisma.poojaBooking.findMany({
      where: {
        userId,
        ...(status ? { status } : {}),
      },
      include: {
        temple: { select: { id: true, name: true, city: true, state: true } },
        service: {
          select: { id: true, name: true, deliveryType: true, reportingTimeMinutes: true },
        },
        participants: true,
      },
      orderBy: [{ createdAt: 'desc' }],
    });
  }

  async getMyBookingDetail(userId: number, bookingId: number) {
    const booking = await this.prisma.poojaBooking.findUnique({
      where: { id: bookingId },
      include: {
        temple: { select: { id: true, name: true, city: true, state: true, address: true } },
        service: true,
        slot: true,
        participants: true,
        statusHistory: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.userId !== userId) {
      throw new ForbiddenException('You do not have permission to view this booking');
    }
    return booking;
  }

  async cancelMyBooking(userId: number, bookingId: number, dto: CancelBookingDto) {
    const booking = await this.prisma.poojaBooking.findUnique({
      where: { id: bookingId },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.userId !== userId) {
      throw new ForbiddenException('You cannot cancel another devotee booking');
    }

    this.assertTransition(booking.status, 'CANCELLED_BY_DEVOTEE');

    return this.prisma.$transaction(async (tx) => {
      await this.releaseSlotCapacity(
        tx,
        booking.slotId,
        booking.participantCount,
        booking.status === 'CONFIRMED',
      );

      const updated = await tx.poojaBooking.update({
        where: { id: bookingId },
        data: {
          status: 'CANCELLED_BY_DEVOTEE',
          cancellationReason: dto.reason.trim(),
        },
      });

      await tx.poojaBookingStatusHistory.create({
        data: {
          bookingId,
          fromStatus: booking.status,
          toStatus: 'CANCELLED_BY_DEVOTEE',
          actorUserId: userId,
          actorRole: 'DEVOTEE',
          reason: dto.reason.trim(),
        },
      });

      return updated;
    });
  }

  async rescheduleMyBooking(
    userId: number,
    bookingId: number,
    dto: RescheduleBookingDto,
  ) {
    await this.featureFlags.assertRescheduleEnabled();

    const booking = await this.prisma.poojaBooking.findUnique({
      where: { id: bookingId },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.userId !== userId) {
      throw new ForbiddenException('You cannot reschedule another devotee booking');
    }

    if (booking.slotId === dto.newSlotId) {
      throw new BadRequestException('New slot must be different from the current slot');
    }

    this.assertTransition(booking.status, 'RESCHEDULED');

    const { slot: newSlot } = await this.validateBookableSlot(
      booking.templeId,
      booking.serviceId,
      dto.newSlotId,
      booking.participantCount,
    );

    const nextActiveStatus = booking.status;

    return this.prisma.$transaction(async (tx) => {
      await this.releaseExpiredHoldsOnSlot(tx, newSlot.id);

      const reserved = await tx.templePoojaSlot.updateMany({
        where: {
          id: newSlot.id,
          status: { in: ['AVAILABLE', 'LIMITED'] },
          reservedBookings: { lte: newSlot.bookingCapacity - 1 },
          reservedParticipants: {
            lte: newSlot.participantCapacity - booking.participantCount,
          },
        },
        data: {
          reservedBookings: { increment: 1 },
          reservedParticipants: { increment: booking.participantCount },
          ...(nextActiveStatus === 'CONFIRMED'
            ? {
                confirmedBookings: { increment: 1 },
                confirmedParticipants: { increment: booking.participantCount },
              }
            : {}),
        },
      });

      if (reserved.count === 0) {
        throw new ConflictException('Requested new slot is no longer available');
      }

      await this.releaseSlotCapacity(
        tx,
        booking.slotId,
        booking.participantCount,
        booking.status === 'CONFIRMED',
      );
      await this.refreshSlotStatus(tx, newSlot.id);

      const updated = await tx.poojaBooking.update({
        where: { id: bookingId },
        data: {
          slotId: newSlot.id,
          bookingDate: newSlot.slotDate,
          slotTimeLabel: `${newSlot.startTime} - ${newSlot.endTime}`,
          status: nextActiveStatus,
        },
      });

      await tx.poojaBookingStatusHistory.create({
        data: {
          bookingId,
          fromStatus: booking.status,
          toStatus: 'RESCHEDULED',
          actorUserId: userId,
          actorRole: 'DEVOTEE',
          reason: dto.reason || `Rescheduled to slot #${newSlot.id}`,
        },
      });

      if (nextActiveStatus !== 'RESCHEDULED') {
        await tx.poojaBookingStatusHistory.create({
          data: {
            bookingId,
            fromStatus: 'RESCHEDULED',
            toStatus: nextActiveStatus,
            actorUserId: userId,
            actorRole: 'DEVOTEE',
            reason: `Active status restored on new slot ${updated.slotTimeLabel}`,
          },
        });
      }

      return updated;
    });
  }

  // ============================================================================
  // DHARMAKARTHA BOOKING MANAGEMENT & STAFF ASSIGNMENT
  // ============================================================================

  async listTempleBookings(
    templeId: number,
    filters: { status?: string; date?: string; serviceId?: number },
  ) {
    return this.prisma.poojaBooking.findMany({
      where: {
        templeId,
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.serviceId ? { serviceId: filters.serviceId } : {}),
        ...(filters.date
          ? { bookingDate: new Date(`${filters.date.slice(0, 10)}T00:00:00.000Z`) }
          : {}),
      },
      include: {
        user: { select: { id: true, fullName: true, phoneNumber: true, email: true } },
        service: { select: { id: true, name: true, pricingModel: true } },
        slot: true,
        participants: true,
        assignedMembership: {
          include: { user: { select: { id: true, fullName: true } } },
        },
      },
      orderBy: [{ bookingDate: 'asc' }, { createdAt: 'desc' }],
    });
  }

  async approveBooking(
    templeId: number,
    bookingId: number,
    actorUserId: number,
    dto: DharmaKarthaApproveBookingDto,
  ) {
    const booking = await this.prisma.poojaBooking.findUnique({
      where: { id: bookingId },
      include: { slot: true },
    });
    if (!booking || booking.templeId !== templeId) {
      throw new NotFoundException('Temple booking not found');
    }

    const flags = await this.featureFlags.getFlags();

    // Paid bookings stay in AWAITING_PAYMENT until M5 payment verification
    const targetStatus =
      booking.isFreeService || flags.pooja_paid_booking_enabled
        ? 'CONFIRMED'
        : 'AWAITING_PAYMENT';

    this.assertTransition(booking.status, targetStatus);

    if (dto.assignedMembershipId !== undefined) {
      await this.assertStaffAssignable(
        templeId,
        dto.assignedMembershipId,
        booking.id,
        booking.slotId,
        booking.slot.startAt,
        booking.slot.endAt,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (targetStatus === 'CONFIRMED') {
        await tx.templePoojaSlot.update({
          where: { id: booking.slotId },
          data: {
            confirmedBookings: { increment: 1 },
            confirmedParticipants: { increment: booking.participantCount },
          },
        });
      }

      const row = await tx.poojaBooking.update({
        where: { id: bookingId },
        data: {
          status: targetStatus,
          ...(dto.assignedMembershipId !== undefined
            ? { assignedMembershipId: dto.assignedMembershipId }
            : {}),
        },
      });

      await tx.poojaBookingStatusHistory.create({
        data: {
          bookingId,
          fromStatus: booking.status,
          toStatus: targetStatus,
          actorUserId,
          actorRole: 'DHARMA_KARTHA',
          reason:
            dto.note ||
            (targetStatus === 'AWAITING_PAYMENT'
              ? 'Approved by Dharmakartha; awaiting M5 payment verification'
              : 'Confirmed by Dharmakartha'),
        },
      });

      await tx.customerNotification.create({
        data: {
          userId: booking.userId,
          title: `Booking ${booking.bookingReference} Approved`,
          message:
            targetStatus === 'CONFIRMED'
              ? `Your pooja booking ${booking.bookingReference} has been confirmed.`
              : `Your pooja booking ${booking.bookingReference} was approved by the temple and is awaiting payment verification (M5).`,
          category: 'pooja',
          linkUrl: `/my-bookings/${booking.id}`,
        },
      });

      return row;
    });

    return {
      ...updated,
      nextStep:
        targetStatus === 'AWAITING_PAYMENT' ? 'PAYMENT_PENDING_M5' : 'CONFIRMED',
    };
  }

  async rejectBooking(
    templeId: number,
    bookingId: number,
    actorUserId: number,
    dto: DharmaKarthaRejectBookingDto,
  ) {
    const booking = await this.prisma.poojaBooking.findUnique({
      where: { id: bookingId },
    });
    if (!booking || booking.templeId !== templeId) {
      throw new NotFoundException('Temple booking not found');
    }

    this.assertTransition(booking.status, 'REJECTED_BY_TEMPLE');

    return this.prisma.$transaction(async (tx) => {
      await this.releaseSlotCapacity(
        tx,
        booking.slotId,
        booking.participantCount,
        false,
      );

      const updated = await tx.poojaBooking.update({
        where: { id: bookingId },
        data: {
          status: 'REJECTED_BY_TEMPLE',
          rejectionReason: dto.reason.trim(),
        },
      });

      await tx.poojaBookingStatusHistory.create({
        data: {
          bookingId,
          fromStatus: booking.status,
          toStatus: 'REJECTED_BY_TEMPLE',
          actorUserId,
          actorRole: 'DHARMA_KARTHA',
          reason: dto.reason.trim(),
        },
      });

      await tx.customerNotification.create({
        data: {
          userId: booking.userId,
          title: `Booking ${booking.bookingReference} Rejected`,
          message: `Your pooja booking request was declined: ${dto.reason.trim()}`,
          category: 'pooja',
          linkUrl: `/my-bookings/${booking.id}`,
        },
      });

      return updated;
    });
  }

  async assignStaff(
    templeId: number,
    bookingId: number,
    actorUserId: number,
    dto: DharmaKarthaAssignStaffDto,
  ) {
    const booking = await this.prisma.poojaBooking.findUnique({
      where: { id: bookingId },
      include: { slot: true },
    });
    if (!booking || booking.templeId !== templeId) {
      throw new NotFoundException('Temple booking not found');
    }

    await this.assertStaffAssignable(
      templeId,
      dto.membershipId,
      booking.id,
      booking.slotId,
      booking.slot.startAt,
      booking.slot.endAt,
    );

    const updated = await this.prisma.poojaBooking.update({
      where: { id: bookingId },
      data: { assignedMembershipId: dto.membershipId },
      include: {
        assignedMembership: {
          include: { user: { select: { id: true, fullName: true } } },
        },
      },
    });

    await this.prisma.poojaBookingStatusHistory.create({
      data: {
        bookingId,
        fromStatus: booking.status,
        toStatus: booking.status,
        actorUserId,
        actorRole: 'DHARMA_KARTHA',
        reason: dto.note || `Assigned temple staff membership #${dto.membershipId}`,
      },
    });

    return updated;
  }

  async completeBooking(
    templeId: number,
    bookingId: number,
    actorUserId: number,
    dto: DharmaKarthaCompleteBookingDto,
  ) {
    const booking = await this.prisma.poojaBooking.findUnique({
      where: { id: bookingId },
    });
    if (!booking || booking.templeId !== templeId) {
      throw new NotFoundException('Temple booking not found');
    }

    this.assertTransition(booking.status, 'COMPLETED');

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.poojaBooking.update({
        where: { id: bookingId },
        data: { status: 'COMPLETED' },
      });

      await tx.poojaBookingStatusHistory.create({
        data: {
          bookingId,
          fromStatus: booking.status,
          toStatus: 'COMPLETED',
          actorUserId,
          actorRole: 'DHARMA_KARTHA',
          reason: dto.note || 'Pooja ritual completed',
        },
      });

      await tx.customerNotification.create({
        data: {
          userId: booking.userId,
          title: `Pooja Completed (${booking.bookingReference})`,
          message: `Swamy Saranam! Your pooja ${booking.serviceNameSnapshot} has been completed.`,
          category: 'pooja',
          linkUrl: `/my-bookings/${booking.id}`,
        },
      });

      return row;
    });

    return updated;
  }

  async getTempleAnalytics(templeId: number) {
    const [totalServices, publishedServices, totalBookings, grouped] = await Promise.all([
      this.prisma.templePoojaService.count({ where: { templeId } }),
      this.prisma.templePoojaService.count({
        where: { templeId, status: 'PUBLISHED' },
      }),
      this.prisma.poojaBooking.count({ where: { templeId } }),
      this.prisma.poojaBooking.groupBy({
        by: ['status'],
        where: { templeId },
        _count: { _all: true },
      }),
    ]);

    const byStatus: Record<string, number> = {};
    for (const row of grouped) {
      byStatus[row.status] = row._count._all;
    }

    return {
      templeId,
      totalServices,
      publishedServices,
      totalBookings,
      byStatus,
    };
  }

  // ============================================================================
  // SUPER ADMIN MONITORING & MODERATION
  // ============================================================================

  async adminListServices(filters: {
    status?: string;
    templeId?: number;
    categoryId?: number;
  }) {
    return this.prisma.templePoojaService.findMany({
      where: {
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.templeId ? { templeId: filters.templeId } : {}),
        ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
      },
      include: {
        temple: { select: { id: true, name: true, city: true, status: true } },
        category: true,
      },
      orderBy: [{ updatedAt: 'desc' }],
    });
  }

  async adminModerateService(
    serviceId: number,
    adminId: number,
    dto: AdminModerateServiceDto,
    ipAddress?: string,
  ) {
    const service = await this.prisma.templePoojaService.findUnique({
      where: { id: serviceId },
    });
    if (!service) throw new NotFoundException('Temple pooja service not found');

    const updated = await this.prisma.templePoojaService.update({
      where: { id: serviceId },
      data: { status: dto.status },
    });

    await this.prisma.adminAuditLog.create({
      data: {
        adminId,
        action: 'MODERATE_TEMPLE_POOJA_SERVICE',
        targetType: 'temple_pooja_services',
        targetId: String(serviceId),
        detailsJson: JSON.stringify({
          previousStatus: service.status,
          newStatus: dto.status,
          reason: dto.reason ?? null,
        }),
        ipAddress: ipAddress || null,
      },
    });

    return updated;
  }

  async adminListBookings(filters: {
    status?: string;
    templeId?: number;
    search?: string;
  }) {
    return this.prisma.poojaBooking.findMany({
      where: {
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.templeId ? { templeId: filters.templeId } : {}),
        ...(filters.search
          ? {
              OR: [
                { bookingReference: { contains: filters.search } },
                { serviceNameSnapshot: { contains: filters.search } },
              ],
            }
          : {}),
      },
      include: {
        user: { select: { id: true, fullName: true, phoneNumber: true, email: true } },
        temple: { select: { id: true, name: true, city: true } },
        service: { select: { id: true, name: true, pricingModel: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 200,
    });
  }

  async adminGetBookingAuditHistory(bookingId: number) {
    const booking = await this.prisma.poojaBooking.findUnique({
      where: { id: bookingId },
      include: {
        participants: true,
        statusHistory: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    return booking;
  }

  // ============================================================================
  // INTERNAL HELPERS
  // ============================================================================

  private assertTransition(fromStatus: string, toStatus: string) {
    const allowed = ALLOWED_BOOKING_TRANSITIONS[fromStatus] || [];
    if (!allowed.includes(toStatus)) {
      throw new ConflictException(
        `Invalid booking transition from ${fromStatus} to ${toStatus}`,
      );
    }
  }

  private async validateBookableSlot(
    templeId: number,
    serviceId: number,
    slotId: number,
    participantCount: number,
  ) {
    const temple = await this.prisma.temple.findUnique({ where: { id: templeId } });
    if (!temple || !['PUBLISHED', 'APPROVED'].includes(temple.status)) {
      throw new NotFoundException('Approved temple not found');
    }

    const service = await this.prisma.templePoojaService.findUnique({
      where: { id: serviceId },
    });
    if (!service || service.templeId !== templeId || service.status !== 'PUBLISHED') {
      throw new NotFoundException('Published pooja service not found');
    }

    if (
      participantCount < service.minParticipants ||
      participantCount > service.maxParticipants
    ) {
      throw new BadRequestException(
        `participantCount must be between ${service.minParticipants} and ${service.maxParticipants}`,
      );
    }

    const slot = await this.prisma.templePoojaSlot.findUnique({
      where: { id: slotId },
      include: { schedule: true },
    });
    if (!slot || slot.serviceId !== serviceId || slot.templeId !== templeId) {
      throw new NotFoundException('Temple pooja slot not found');
    }

    if (!['AVAILABLE', 'LIMITED'].includes(slot.status)) {
      throw new ConflictException(`Slot is currently ${slot.status}`);
    }

    // Check active schedule exception blocking this date/time
    const exceptions = await this.prisma.templePoojaScheduleException.findMany({
      where: {
        templeId,
        serviceId,
        exceptionDate: slot.slotDate,
      },
    });
    const blockedByException = exceptions.some(
      (ex) =>
        (!ex.blockedSlotTime || ex.blockedSlotTime === slot.startTime) &&
        ['CLOSURE', 'CANCELLATION', 'PRIEST_UNAVAILABLE', 'MAINTENANCE'].includes(
          ex.exceptionType,
        ),
    );
    if (blockedByException) {
      throw new ConflictException('This slot is blocked by a temple schedule exception');
    }

    return { temple, service, slot };
  }

  private async assertStaffAssignable(
    templeId: number,
    membershipId: number,
    bookingId: number,
    slotId: number,
    startAt: Date,
    endAt: Date,
  ) {
    const membership = await this.prisma.templeMembership.findUnique({
      where: { id: membershipId },
    });
    if (!membership || membership.templeId !== templeId || membership.status !== 'APPROVED') {
      throw new BadRequestException('Invalid approved temple staff membership');
    }

    const overlappingBooking = await this.prisma.poojaBooking.findFirst({
      where: {
        id: { not: bookingId },
        templeId,
        assignedMembershipId: membershipId,
        status: { in: ['REQUEST_SUBMITTED', 'AWAITING_PAYMENT', 'CONFIRMED'] },
        slot: {
          startAt: { lt: endAt },
          endAt: { gt: startAt },
        },
      },
    });

    if (overlappingBooking) {
      throw new ConflictException(
        'Staff member is already assigned to an overlapping pooja booking',
      );
    }

    const overlappingSlot = await this.prisma.templePoojaSlot.findFirst({
      where: {
        id: { not: slotId },
        templeId,
        assignedMembershipId: membershipId,
        status: { notIn: ['CANCELLED', 'BLOCKED'] },
        startAt: { lt: endAt },
        endAt: { gt: startAt },
      },
    });

    if (overlappingSlot) {
      throw new ConflictException(
        'Staff member is already assigned to an overlapping slot',
      );
    }
  }

  private async releaseExpiredHoldsOnSlot(tx: any, slotId: number) {
    const now = new Date();
    const expiredHolds = await tx.poojaBooking.findMany({
      where: {
        slotId,
        status: 'SLOT_HELD',
        holdExpiresAt: { lt: now },
      },
    });

    for (const hold of expiredHolds) {
      await tx.poojaBooking.update({
        where: { id: hold.id },
        data: { status: 'EXPIRED' },
      });
      await tx.poojaBookingStatusHistory.create({
        data: {
          bookingId: hold.id,
          fromStatus: 'SLOT_HELD',
          toStatus: 'EXPIRED',
          actorRole: 'SYSTEM',
          reason: 'Temporary slot hold expired',
        },
      });
      await this.releaseSlotCapacity(tx, slotId, hold.participantCount, false);
    }
  }

  private async releaseSlotCapacity(
    tx: any,
    slotId: number,
    participantCount: number,
    wasConfirmed: boolean,
  ) {
    const slot = await tx.templePoojaSlot.findUnique({ where: { id: slotId } });
    if (!slot) return;

    const nextReservedBookings = Math.max(0, slot.reservedBookings - 1);
    const nextReservedParticipants = Math.max(
      0,
      slot.reservedParticipants - participantCount,
    );
    const nextConfirmedBookings = wasConfirmed
      ? Math.max(0, slot.confirmedBookings - 1)
      : slot.confirmedBookings;
    const nextConfirmedParticipants = wasConfirmed
      ? Math.max(0, slot.confirmedParticipants - participantCount)
      : slot.confirmedParticipants;

    let nextStatus = slot.status;
    if (['AVAILABLE', 'LIMITED', 'FULLY_BOOKED'].includes(slot.status)) {
      if (
        nextReservedBookings >= slot.bookingCapacity ||
        nextReservedParticipants >= slot.participantCapacity
      ) {
        nextStatus = 'FULLY_BOOKED';
      } else if (nextReservedBookings > 0) {
        nextStatus = 'LIMITED';
      } else {
        nextStatus = 'AVAILABLE';
      }
    }

    await tx.templePoojaSlot.update({
      where: { id: slotId },
      data: {
        reservedBookings: nextReservedBookings,
        reservedParticipants: nextReservedParticipants,
        confirmedBookings: nextConfirmedBookings,
        confirmedParticipants: nextConfirmedParticipants,
        status: nextStatus,
      },
    });
  }

  private async refreshSlotStatus(tx: any, slotId: number) {
    const slot = await tx.templePoojaSlot.findUnique({ where: { id: slotId } });
    if (!slot || !['AVAILABLE', 'LIMITED', 'FULLY_BOOKED'].includes(slot.status)) return;

    let nextStatus = 'AVAILABLE';
    if (
      slot.reservedBookings >= slot.bookingCapacity ||
      slot.reservedParticipants >= slot.participantCapacity
    ) {
      nextStatus = 'FULLY_BOOKED';
    } else if (slot.reservedBookings > 0) {
      nextStatus = 'LIMITED';
    }

    if (nextStatus !== slot.status) {
      await tx.templePoojaSlot.update({
        where: { id: slotId },
        data: { status: nextStatus },
      });
    }
  }

  private generateBookingReference(): string {
    const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const randPart = Math.random().toString(36).slice(2, 8).toUpperCase();
    return `SA-PB-${datePart}-${randPart}`;
  }
}
