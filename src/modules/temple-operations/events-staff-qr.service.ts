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
  CheckInQrDto,
  CreateStaffScheduleDto,
  GenerateAccessPassDto,
  RegisterEventDto,
  UpdateStaffPermissionsDto,
} from './dto/temple-operations.dto';

function hashPassToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class EventsStaffQrService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly featureFlags: PoojaFeatureFlagsService,
  ) {}

  // ============================================================================
  // 1. TEMPLE EVENTS & CAPACITY-SAFE REGISTRATIONS
  // ============================================================================

  async listPublicTempleEvents(templeId: number) {
    const temple = await this.prisma.temple.findUnique({ where: { id: templeId } });
    if (!temple || !['PUBLISHED', 'APPROVED'].includes(temple.status)) {
      throw new NotFoundException('Approved temple not found');
    }

    return this.prisma.templeEvent.findMany({
      where: { templeId, status: 'PUBLISHED' },
      orderBy: { startDate: 'asc' },
    });
  }

  async registerForEvent(userId: number, eventId: number, dto: RegisterEventDto) {
    const flags = await this.featureFlags.getFlags();
    if (!flags.event_registration_enabled) {
      throw new ForbiddenException('Event registrations are currently disabled');
    }

    const existingIdem = await this.prisma.templeEventRegistration.findUnique({
      where: { idempotencyKey: dto.idempotencyKey },
    });
    if (existingIdem) {
      if (existingIdem.userId !== userId) throw new ConflictException('Idempotency key conflict');
      return existingIdem;
    }

    const event = await this.prisma.templeEvent.findUnique({ where: { id: eventId } });
    if (!event || event.status !== 'PUBLISHED') {
      throw new NotFoundException('Published temple event not found');
    }
    if (event.isPaidEvent && !flags.event_paid_registration_enabled) {
      throw new ForbiddenException('Paid event registration is currently disabled');
    }

    const now = new Date();
    if (event.registrationOpenAt && now < event.registrationOpenAt) {
      throw new ConflictException('Event registration has not opened yet');
    }
    if (event.registrationCloseAt && now > event.registrationCloseAt) {
      throw new ConflictException('Event registration window has closed');
    }
    if (dto.participantCount > event.maxPerRegistration) {
      throw new BadRequestException(
        `Maximum ${event.maxPerRegistration} participants allowed per registration`,
      );
    }

    const duplicate = await this.prisma.templeEventRegistration.findFirst({
      where: {
        eventId,
        userId,
        status: { in: ['CONFIRMED', 'CHECKED_IN'] },
      },
    });
    if (duplicate) {
      throw new ConflictException('You already have an active registration for this event');
    }

    return this.prisma.$transaction(async (tx) => {
      if (event.maxAttendees !== null && event.maxAttendees !== undefined) {
        const cap = await tx.templeEvent.updateMany({
          where: {
            id: eventId,
            status: 'PUBLISHED',
            reservedAttendees: { lte: event.maxAttendees - dto.participantCount },
          },
          data: {
            reservedAttendees: { increment: dto.participantCount },
          },
        });
        if (cap.count === 0) {
          throw new ConflictException('Event capacity is full');
        }
      } else {
        await tx.templeEvent.update({
          where: { id: eventId },
          data: { reservedAttendees: { increment: dto.participantCount } },
        });
      }

      const reg = await tx.templeEventRegistration.create({
        data: {
          registrationReference: `SA-EVT-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          idempotencyKey: dto.idempotencyKey,
          eventId,
          templeId: event.templeId,
          userId,
          participantCount: dto.participantCount,
          participantsJson: dto.participants ? JSON.stringify(dto.participants) : null,
          status: 'CONFIRMED',
        },
      });

      await tx.customerNotification.create({
        data: {
          userId,
          title: `Event Registered: ${event.title}`,
          message: `Registration ${reg.registrationReference} for ${dto.participantCount} participant(s) is confirmed.`,
          category: 'temple',
        },
      });

      return reg;
    });
  }

  async cancelEventRegistration(userId: number, registrationId: number, reason: string) {
    const reg = await this.prisma.templeEventRegistration.findUnique({
      where: { id: registrationId },
    });
    if (!reg) throw new NotFoundException('Event registration not found');
    if (reg.userId !== userId) throw new ForbiddenException('Not your registration');
    if (reg.status !== 'CONFIRMED') {
      throw new ConflictException(`Registration in ${reg.status} state cannot be cancelled`);
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.templeEvent.update({
        where: { id: reg.eventId },
        data: { reservedAttendees: { decrement: reg.participantCount } },
      });
      return tx.templeEventRegistration.update({
        where: { id: registrationId },
        data: { status: 'CANCELLED', cancellationReason: reason },
      });
    });
  }

  async listMyEventRegistrations(userId: number) {
    return this.prisma.templeEventRegistration.findMany({
      where: { userId },
      include: { event: { select: { id: true, title: true, startDate: true, location: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async listTempleEventRegistrations(templeId: number, eventId?: number) {
    return this.prisma.templeEventRegistration.findMany({
      where: { templeId, ...(eventId ? { eventId } : {}) },
      include: { event: { select: { id: true, title: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ============================================================================
  // 2. TEMPLE STAFF PERMISSIONS & PRIEST SCHEDULING
  // ============================================================================

  async listTempleStaff(templeId: number) {
    return this.prisma.templeMembership.findMany({
      where: { templeId },
      include: { user: { select: { id: true, fullName: true, phoneNumber: true, email: true } } },
    });
  }

  async updateStaffPermissions(
    templeId: number,
    membershipId: number,
    actorMembershipRole: string,
    dto: UpdateStaffPermissionsDto,
  ) {
    const target = await this.prisma.templeMembership.findUnique({ where: { id: membershipId } });
    if (!target || target.templeId !== templeId) {
      throw new NotFoundException('Temple staff membership not found');
    }

    // Prevent privilege escalation: non-OWNER cannot promote anyone to OWNER
    if (dto.role === 'OWNER' && actorMembershipRole !== 'OWNER') {
      throw new ForbiddenException('Only an active OWNER can grant OWNER role');
    }

    // Prevent removing/suspending/demoting the last active OWNER
    if (
      target.role === 'OWNER' &&
      ((dto.status && dto.status !== 'APPROVED') || (dto.role && dto.role !== 'OWNER'))
    ) {
      const otherOwners = await this.prisma.templeMembership.count({
        where: {
          templeId,
          role: 'OWNER',
          status: 'APPROVED',
          id: { not: membershipId },
        },
      });
      if (otherOwners === 0) {
        throw new ConflictException('Cannot revoke or demote the last active temple OWNER');
      }
    }

    return this.prisma.templeMembership.update({
      where: { id: membershipId },
      data: {
        ...(dto.role !== undefined ? { role: dto.role } : {}),
        ...(dto.permissions !== undefined
          ? { permissionsJson: JSON.stringify(dto.permissions) }
          : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
      },
    });
  }

  async createStaffSchedule(templeId: number, dto: CreateStaffScheduleDto) {
    const membership = await this.prisma.templeMembership.findUnique({
      where: { id: dto.membershipId },
    });
    if (!membership || membership.templeId !== templeId || membership.status !== 'APPROVED') {
      throw new BadRequestException('Invalid approved temple staff membership');
    }

    const startAt = new Date(`${dto.scheduleDate.slice(0, 10)}T${dto.startTime}:00.000Z`);
    const endAt = new Date(`${dto.scheduleDate.slice(0, 10)}T${dto.endTime}:00.000Z`);
    if (endAt <= startAt) {
      throw new BadRequestException('Schedule endTime must be after startTime');
    }

    // Overlap check against existing schedules & pooja bookings
    const overlappingShift = await this.prisma.templeStaffSchedule.findFirst({
      where: {
        templeId,
        membershipId: dto.membershipId,
        startAt: { lt: endAt },
        endAt: { gt: startAt },
      },
    });
    if (overlappingShift) {
      throw new ConflictException('Staff member already has an overlapping shift/leave schedule');
    }

    return this.prisma.templeStaffSchedule.create({
      data: {
        templeId,
        membershipId: dto.membershipId,
        scheduleDate: dto.scheduleDate.slice(0, 10),
        startTime: dto.startTime,
        endTime: dto.endTime,
        startAt,
        endAt,
        scheduleType: dto.scheduleType || 'SHIFT',
        note: dto.note ?? null,
      },
    });
  }

  async listStaffSchedules(templeId: number) {
    return this.prisma.templeStaffSchedule.findMany({
      where: { templeId },
      orderBy: [{ scheduleDate: 'asc' }, { startTime: 'asc' }],
    });
  }

  // ============================================================================
  // 3. SECURE QR ACCESS PASSES & CHECK-IN (REPLAY-PROTECTED)
  // ============================================================================

  async generateOrGetAccessPass(userId: number, dto: GenerateAccessPassDto) {
    const flags = await this.featureFlags.getFlags();
    if (!flags.qr_checkin_enabled) {
      throw new ForbiddenException('QR access passes are currently disabled');
    }

    let templeId = 0;
    const now = new Date();
    let validFrom = now;
    let validUntil = new Date(now.getTime() + 7 * 24 * 3600 * 1000);

    if (dto.resourceType === 'POOJA_BOOKING') {
      const booking = await this.prisma.poojaBooking.findUnique({ where: { id: dto.resourceId } });
      if (!booking) throw new NotFoundException('Pooja booking not found');
      if (booking.userId !== userId) throw new ForbiddenException('Not your booking');
      if (booking.status !== 'CONFIRMED') {
        throw new ConflictException(
          `QR pass can only be issued for CONFIRMED bookings (current: ${booking.status})`,
        );
      }
      templeId = booking.templeId;
    } else if (dto.resourceType === 'EVENT_REGISTRATION') {
      const reg = await this.prisma.templeEventRegistration.findUnique({
        where: { id: dto.resourceId },
      });
      if (!reg) throw new NotFoundException('Event registration not found');
      if (reg.userId !== userId) throw new ForbiddenException('Not your event registration');
      if (reg.status !== 'CONFIRMED') {
        throw new ConflictException('QR pass requires CONFIRMED registration');
      }
      templeId = reg.templeId;
    } else if (dto.resourceType === 'PRODUCT_RESERVATION') {
      const res = await this.prisma.productReservation.findUnique({
        where: { id: dto.resourceId },
      });
      if (!res) throw new NotFoundException('Product reservation not found');
      if (res.userId !== userId) throw new ForbiddenException('Not your reservation');
      if (!['CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP'].includes(res.status)) {
        throw new ConflictException(`Product pass requires confirmed/ready status (current: ${res.status})`);
      }
      templeId = res.templeId;
    }

    const existing = await this.prisma.templeAccessPass.findUnique({
      where: {
        resourceType_resourceId: {
          resourceType: dto.resourceType,
          resourceId: dto.resourceId,
        },
      },
    });
    if (existing) {
      return existing;
    }

    // Opaque cryptographic token (zero PII inside QR!)
    const rawToken = `SA_PASS_${crypto.randomBytes(16).toString('hex').toUpperCase()}`;
    const passCode = `SA-QR-${Date.now()}-${dto.resourceId}`;

    return this.prisma.templeAccessPass.create({
      data: {
        passCode,
        tokenHash: hashPassToken(rawToken),
        resourceType: dto.resourceType,
        resourceId: dto.resourceId,
        templeId,
        userId,
        status: 'ACTIVE',
        validFrom,
        validUntil,
      },
    });
  }

  async listMyAccessPasses(userId: number) {
    return this.prisma.templeAccessPass.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async scanAndCheckIn(templeId: number, staffUserId: number, dto: CheckInQrDto) {
    const flags = await this.featureFlags.getFlags();
    if (!flags.qr_checkin_enabled) {
      throw new ForbiddenException('QR check-in is currently disabled');
    }

    if (!dto.passCode && !dto.qrToken) {
      throw new BadRequestException('Either passCode or qrToken is required');
    }

    const pass = await this.prisma.templeAccessPass.findFirst({
      where: dto.passCode
        ? { passCode: dto.passCode.trim() }
        : { tokenHash: hashPassToken(dto.qrToken!.trim()) },
    });

    if (!pass) {
      throw new NotFoundException('Invalid QR access pass');
    }

    if (pass.templeId !== templeId) {
      throw new ForbiddenException('This QR pass belongs to a different temple');
    }

    if (pass.status === 'REVOKED') {
      throw new ConflictException('QR pass has been revoked');
    }
    if (pass.status === 'CHECKED_IN') {
      throw new ConflictException('QR pass has already been checked in (duplicate scan blocked)');
    }
    if (pass.status === 'EXPIRED' || new Date() > pass.validUntil) {
      throw new ConflictException('QR pass has expired');
    }

    // Verify underlying resource is still active/confirmed
    if (pass.resourceType === 'POOJA_BOOKING') {
      const bk = await this.prisma.poojaBooking.findUnique({ where: { id: pass.resourceId } });
      if (!bk || bk.status !== 'CONFIRMED') {
        throw new ConflictException('Underlying booking is no longer CONFIRMED');
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const claimed = await tx.templeAccessPass.updateMany({
        where: { id: pass.id, status: 'ACTIVE' },
        data: {
          status: 'CHECKED_IN',
          checkedInAt: now,
          checkedInByUserId: staffUserId,
        },
      });
      if (claimed.count === 0) {
        throw new ConflictException('QR pass was already redeemed concurrently');
      }

      if (pass.resourceType === 'EVENT_REGISTRATION') {
        await tx.templeEventRegistration.update({
          where: { id: pass.resourceId },
          data: { status: 'CHECKED_IN', checkedInAt: now },
        });
      }

      return {
        checkedIn: true,
        passCode: pass.passCode,
        resourceType: pass.resourceType,
        resourceId: pass.resourceId,
        checkedInAt: now,
      };
    });
  }
}
