import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import {
  CreatePoojaCategoryDto,
  CreatePoojaScheduleDto,
  CreatePoojaTemplateDto,
  CreateScheduleExceptionDto,
  CreateTemplePoojaServiceDto,
  GenerateSlotsDto,
  UpdatePoojaCategoryDto,
  UpdatePoojaScheduleDto,
  UpdatePoojaTemplateDto,
  UpdateSlotDto,
  UpdateTemplePoojaServiceDto,
} from './dto/pooja-booking.dto';

const IST_OFFSET_MS = 330 * 60 * 1000; // +05:30

export function parseTimeToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  return Number(hStr) * 60 + Number(mStr);
}

export function formatMinutesToHHMM(totalMin: number): string {
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function buildIstDate(dateStr: string): Date {
  // dateStr formatted YYYY-MM-DD (or ISO) -> UTC midnight representing calendar date
  const ymd = dateStr.slice(0, 10);
  return new Date(`${ymd}T00:00:00.000Z`);
}

export function buildIstDateTime(ymd: string, hhmm: string): Date {
  // Construct UTC Date representing YYYY-MM-DD HH:MM in Asia/Kolkata (+05:30)
  const utcMidnight = new Date(`${ymd}T00:00:00.000Z`).getTime();
  const minOffset = parseTimeToMinutes(hhmm) * 60 * 1000;
  return new Date(utcMidnight + minOffset - IST_OFFSET_MS);
}

export function getDayOfWeekIst(ymd: string): number {
  const dt = new Date(`${ymd}T12:00:00.000Z`);
  return dt.getUTCDay(); // 0 (Sun) - 6 (Sat)
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

function resolveTranslatedText(
  translationsJson: string | null | undefined,
  lang: string | undefined,
  field: string,
  fallback: string | null | undefined,
): string | null | undefined {
  if (!translationsJson || !lang || lang === 'en') return fallback;
  try {
    const parsed = JSON.parse(translationsJson);
    if (parsed && parsed[lang] && parsed[lang][field]) {
      return parsed[lang][field];
    }
  } catch {
    // ignore invalid json
  }
  return fallback;
}

@Injectable()
export class PoojaCatalogService {
  constructor(private readonly prisma: PrismaService) {}

  // ============================================================================
  // ADMIN MASTER CATEGORIES & TEMPLATES
  // ============================================================================

  async listCategories(includeInactive = false) {
    return this.prisma.poojaServiceCategory.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: [{ displayOrder: 'asc' }, { id: 'asc' }],
    });
  }

  async createCategory(dto: CreatePoojaCategoryDto, adminId: number, ipAddress?: string) {
    const existing = await this.prisma.poojaServiceCategory.findFirst({
      where: { OR: [{ code: dto.code }, { slug: dto.slug }] },
    });
    if (existing) {
      throw new ConflictException('Category code or slug already exists');
    }

    const created = await this.prisma.poojaServiceCategory.create({
      data: {
        code: dto.code.trim().toUpperCase(),
        slug: slugify(dto.slug),
        name: dto.name.trim(),
        description: dto.description ?? null,
        displayOrder: dto.displayOrder ?? 0,
        isActive: dto.isActive ?? true,
        translationsJson: dto.translationsJson ?? null,
      },
    });

    await this.prisma.adminAuditLog.create({
      data: {
        adminId,
        action: 'CREATE_POOJA_CATEGORY',
        targetType: 'pooja_service_categories',
        targetId: String(created.id),
        detailsJson: JSON.stringify({ code: created.code, name: created.name }),
        ipAddress: ipAddress || null,
      },
    });

    return created;
  }

  async updateCategory(
    id: number,
    dto: UpdatePoojaCategoryDto,
    adminId: number,
    ipAddress?: string,
  ) {
    const existing = await this.prisma.poojaServiceCategory.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Pooja category not found');

    const updated = await this.prisma.poojaServiceCategory.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.displayOrder !== undefined ? { displayOrder: dto.displayOrder } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.translationsJson !== undefined
          ? { translationsJson: dto.translationsJson }
          : {}),
      },
    });

    await this.prisma.adminAuditLog.create({
      data: {
        adminId,
        action: 'UPDATE_POOJA_CATEGORY',
        targetType: 'pooja_service_categories',
        targetId: String(id),
        detailsJson: JSON.stringify(dto),
        ipAddress: ipAddress || null,
      },
    });

    return updated;
  }

  async listTemplates(categoryId?: number, includeInactive = false) {
    return this.prisma.poojaServiceTemplate.findMany({
      where: {
        ...(categoryId ? { categoryId } : {}),
        ...(includeInactive ? {} : { isActive: true }),
      },
      include: { category: true },
      orderBy: [{ id: 'asc' }],
    });
  }

  async createTemplate(dto: CreatePoojaTemplateDto, adminId: number, ipAddress?: string) {
    const category = await this.prisma.poojaServiceCategory.findUnique({
      where: { id: dto.categoryId },
    });
    if (!category) throw new NotFoundException('Pooja category not found');

    const slug = slugify(dto.slug);
    const existing = await this.prisma.poojaServiceTemplate.findUnique({ where: { slug } });
    if (existing) throw new ConflictException('Template slug already exists');

    const created = await this.prisma.poojaServiceTemplate.create({
      data: {
        categoryId: dto.categoryId,
        slug,
        name: dto.name.trim(),
        deityName: dto.deityName ?? null,
        defaultDurationMin: dto.defaultDurationMin ?? 30,
        defaultDeliveryType: dto.defaultDeliveryType ?? 'IN_PERSON_POOJA',
        description: dto.description ?? null,
        significance: dto.significance ?? null,
        isActive: dto.isActive ?? true,
        translationsJson: dto.translationsJson ?? null,
      },
      include: { category: true },
    });

    await this.prisma.adminAuditLog.create({
      data: {
        adminId,
        action: 'CREATE_POOJA_TEMPLATE',
        targetType: 'pooja_service_templates',
        targetId: String(created.id),
        detailsJson: JSON.stringify({ slug: created.slug, name: created.name }),
        ipAddress: ipAddress || null,
      },
    });

    return created;
  }

  async updateTemplate(
    id: number,
    dto: UpdatePoojaTemplateDto,
    adminId: number,
    ipAddress?: string,
  ) {
    const existing = await this.prisma.poojaServiceTemplate.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Pooja template not found');

    if (dto.categoryId !== undefined) {
      const cat = await this.prisma.poojaServiceCategory.findUnique({
        where: { id: dto.categoryId },
      });
      if (!cat) throw new NotFoundException('Pooja category not found');
    }

    const updated = await this.prisma.poojaServiceTemplate.update({
      where: { id },
      data: {
        ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.deityName !== undefined ? { deityName: dto.deityName } : {}),
        ...(dto.defaultDurationMin !== undefined
          ? { defaultDurationMin: dto.defaultDurationMin }
          : {}),
        ...(dto.defaultDeliveryType !== undefined
          ? { defaultDeliveryType: dto.defaultDeliveryType }
          : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.significance !== undefined ? { significance: dto.significance } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.translationsJson !== undefined
          ? { translationsJson: dto.translationsJson }
          : {}),
      },
      include: { category: true },
    });

    await this.prisma.adminAuditLog.create({
      data: {
        adminId,
        action: 'UPDATE_POOJA_TEMPLATE',
        targetType: 'pooja_service_templates',
        targetId: String(id),
        detailsJson: JSON.stringify(dto),
        ipAddress: ipAddress || null,
      },
    });

    return updated;
  }

  // ============================================================================
  // DHARMAKARTHA TEMPLE POOJA SERVICES CRUD
  // ============================================================================

  async listDharmaKarthaServices(templeId: number, status?: string) {
    await this.ensureTempleExists(templeId);
    return this.prisma.templePoojaService.findMany({
      where: {
        templeId,
        ...(status ? { status } : {}),
      },
      include: {
        category: true,
        template: true,
        schedules: { where: { isActive: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
    });
  }

  async createTempleService(templeId: number, dto: CreateTemplePoojaServiceDto) {
    await this.ensureTempleExists(templeId);

    const category = await this.prisma.poojaServiceCategory.findUnique({
      where: { id: dto.categoryId },
    });
    if (!category) throw new NotFoundException('Pooja category not found');

    if (dto.templateId !== undefined) {
      const template = await this.prisma.poojaServiceTemplate.findUnique({
        where: { id: dto.templateId },
      });
      if (!template) throw new NotFoundException('Pooja template not found');
    }

    const minP = dto.minParticipants ?? 1;
    const maxP = dto.maxParticipants ?? 5;
    if (minP > maxP) {
      throw new BadRequestException('minParticipants cannot exceed maxParticipants');
    }

    const pricingModel = dto.pricingModel ?? 'FIXED';
    const basePrice = pricingModel === 'FREE' ? 0 : (dto.basePriceInr ?? 0);
    const additionalCharges = pricingModel === 'FREE' ? 0 : (dto.additionalChargesInr ?? 0);
    const taxRate = pricingModel === 'FREE' ? 0 : (dto.taxRatePercent ?? 0);

    const baseSlug = slugify(dto.slug || dto.name) || `pooja-${Date.now()}`;
    const existingSlug = await this.prisma.templePoojaService.findUnique({
      where: { templeId_slug: { templeId, slug: baseSlug } },
    });
    const finalSlug = existingSlug ? `${baseSlug}-${Date.now().toString().slice(-4)}` : baseSlug;

    return this.prisma.templePoojaService.create({
      data: {
        templeId,
        categoryId: dto.categoryId,
        templateId: dto.templateId ?? null,
        slug: finalSlug,
        name: dto.name.trim(),
        deityName: dto.deityName ?? null,
        shortDescription: dto.shortDescription ?? null,
        description: dto.description ?? null,
        significance: dto.significance ?? null,
        imageUrl: dto.imageUrl ?? null,
        deliveryType: dto.deliveryType ?? 'IN_PERSON_POOJA',
        pricingModel,
        basePriceInr: basePrice,
        additionalChargesInr: additionalCharges,
        taxRatePercent: taxRate,
        durationMinutes: dto.durationMinutes ?? 30,
        minParticipants: minP,
        maxParticipants: maxP,
        reportingTimeMinutes: dto.reportingTimeMinutes ?? 15,
        arrivalInstructions: dto.arrivalInstructions ?? null,
        dressCode: dto.dressCode ?? null,
        materialsIncluded: dto.materialsIncluded ?? null,
        materialsRequired: dto.materialsRequired ?? null,
        requiresGotram: dto.requiresGotram ?? false,
        requiresNakshatram: dto.requiresNakshatram ?? false,
        cancellationPolicy: dto.cancellationPolicy ?? null,
        reschedulingPolicy: dto.reschedulingPolicy ?? null,
        requiresApproval: dto.requiresApproval ?? true,
        status: dto.status ?? 'DRAFT',
        translationsJson: dto.translationsJson ?? null,
      },
      include: { category: true, template: true },
    });
  }

  async updateTempleService(
    templeId: number,
    serviceId: number,
    dto: UpdateTemplePoojaServiceDto,
  ) {
    const existing = await this.prisma.templePoojaService.findUnique({
      where: { id: serviceId },
    });
    if (!existing || existing.templeId !== templeId) {
      throw new NotFoundException('Temple pooja service not found');
    }

    if (existing.status === 'SUSPENDED' && dto.status === 'PUBLISHED') {
      throw new BadRequestException(
        'Suspended pooja service can only be restored by Super Admin',
      );
    }

    if (dto.categoryId !== undefined) {
      const cat = await this.prisma.poojaServiceCategory.findUnique({
        where: { id: dto.categoryId },
      });
      if (!cat) throw new NotFoundException('Pooja category not found');
    }

    const minP = dto.minParticipants ?? existing.minParticipants;
    const maxP = dto.maxParticipants ?? existing.maxParticipants;
    if (minP > maxP) {
      throw new BadRequestException('minParticipants cannot exceed maxParticipants');
    }

    const pricingModel = dto.pricingModel ?? existing.pricingModel;
    const basePrice =
      pricingModel === 'FREE'
        ? 0
        : (dto.basePriceInr ?? Number(existing.basePriceInr));
    const additionalCharges =
      pricingModel === 'FREE'
        ? 0
        : (dto.additionalChargesInr ?? Number(existing.additionalChargesInr));
    const taxRate =
      pricingModel === 'FREE'
        ? 0
        : (dto.taxRatePercent ?? Number(existing.taxRatePercent));

    return this.prisma.templePoojaService.update({
      where: { id: serviceId },
      data: {
        ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.deityName !== undefined ? { deityName: dto.deityName } : {}),
        ...(dto.shortDescription !== undefined
          ? { shortDescription: dto.shortDescription }
          : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.significance !== undefined ? { significance: dto.significance } : {}),
        ...(dto.imageUrl !== undefined ? { imageUrl: dto.imageUrl } : {}),
        ...(dto.deliveryType !== undefined ? { deliveryType: dto.deliveryType } : {}),
        pricingModel,
        basePriceInr: basePrice,
        additionalChargesInr: additionalCharges,
        taxRatePercent: taxRate,
        ...(dto.durationMinutes !== undefined
          ? { durationMinutes: dto.durationMinutes }
          : {}),
        minParticipants: minP,
        maxParticipants: maxP,
        ...(dto.reportingTimeMinutes !== undefined
          ? { reportingTimeMinutes: dto.reportingTimeMinutes }
          : {}),
        ...(dto.arrivalInstructions !== undefined
          ? { arrivalInstructions: dto.arrivalInstructions }
          : {}),
        ...(dto.dressCode !== undefined ? { dressCode: dto.dressCode } : {}),
        ...(dto.materialsIncluded !== undefined
          ? { materialsIncluded: dto.materialsIncluded }
          : {}),
        ...(dto.materialsRequired !== undefined
          ? { materialsRequired: dto.materialsRequired }
          : {}),
        ...(dto.requiresGotram !== undefined
          ? { requiresGotram: dto.requiresGotram }
          : {}),
        ...(dto.requiresNakshatram !== undefined
          ? { requiresNakshatram: dto.requiresNakshatram }
          : {}),
        ...(dto.cancellationPolicy !== undefined
          ? { cancellationPolicy: dto.cancellationPolicy }
          : {}),
        ...(dto.reschedulingPolicy !== undefined
          ? { reschedulingPolicy: dto.reschedulingPolicy }
          : {}),
        ...(dto.requiresApproval !== undefined
          ? { requiresApproval: dto.requiresApproval }
          : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.translationsJson !== undefined
          ? { translationsJson: dto.translationsJson }
          : {}),
      },
      include: { category: true, template: true },
    });
  }

  async deleteOrArchiveTempleService(templeId: number, serviceId: number) {
    const existing = await this.prisma.templePoojaService.findUnique({
      where: { id: serviceId },
    });
    if (!existing || existing.templeId !== templeId) {
      throw new NotFoundException('Temple pooja service not found');
    }

    const bookingsCount = await this.prisma.poojaBooking.count({
      where: { serviceId },
    });

    if (bookingsCount > 0) {
      const archived = await this.prisma.templePoojaService.update({
        where: { id: serviceId },
        data: { status: 'ARCHIVED' },
      });
      return { action: 'ARCHIVED', service: archived };
    }

    await this.prisma.templePoojaService.delete({ where: { id: serviceId } });
    return { action: 'DELETED', id: serviceId };
  }

  // ============================================================================
  // SCHEDULES, EXCEPTIONS & SLOT GENERATION
  // ============================================================================

  async listSchedules(templeId: number, serviceId: number) {
    await this.ensureServiceBelongsToTemple(templeId, serviceId);
    return this.prisma.templePoojaSchedule.findMany({
      where: { templeId, serviceId },
      orderBy: [{ isActive: 'desc' }, { id: 'desc' }],
    });
  }

  async createSchedule(
    templeId: number,
    serviceId: number,
    dto: CreatePoojaScheduleDto,
  ) {
    const service = await this.ensureServiceBelongsToTemple(templeId, serviceId);
    const startMin = parseTimeToMinutes(dto.startTime);
    const endMin = parseTimeToMinutes(dto.endTime);
    if (endMin <= startMin) {
      throw new BadRequestException('Schedule endTime must be after startTime');
    }

    const startDate = buildIstDate(dto.startDate);
    const endDate = dto.endDate ? buildIstDate(dto.endDate) : null;
    if (endDate && endDate < startDate) {
      throw new BadRequestException('Schedule endDate cannot be before startDate');
    }

    const exclusiveSlot = dto.exclusiveSlot ?? false;
    const maxBookingsPerSlot = exclusiveSlot ? 1 : (dto.maxBookingsPerSlot ?? 1);

    return this.prisma.templePoojaSchedule.create({
      data: {
        templeId,
        serviceId,
        scheduleType: dto.scheduleType ?? 'RECURRING_DAILY',
        daysOfWeekJson: dto.daysOfWeek ? JSON.stringify(dto.daysOfWeek) : null,
        startDate,
        endDate,
        startTime: dto.startTime,
        endTime: dto.endTime,
        slotDurationMin: dto.slotDurationMin ?? service.durationMinutes,
        maxBookingsPerSlot,
        maxParticipantsPerSlot: dto.maxParticipantsPerSlot ?? service.maxParticipants,
        exclusiveSlot,
        advanceMinHours: dto.advanceMinHours ?? 2,
        advanceMaxDays: dto.advanceMaxDays ?? 60,
        cutoffMinutesBefore: dto.cutoffMinutesBefore ?? 60,
        specialPriceInr: dto.specialPriceInr ?? null,
        timezone: dto.timezone ?? 'Asia/Kolkata',
        isActive: dto.isActive ?? true,
      },
    });
  }

  async updateSchedule(
    templeId: number,
    scheduleId: number,
    dto: UpdatePoojaScheduleDto,
  ) {
    const existing = await this.prisma.templePoojaSchedule.findUnique({
      where: { id: scheduleId },
    });
    if (!existing || existing.templeId !== templeId) {
      throw new NotFoundException('Pooja schedule not found');
    }

    const startTime = dto.startTime ?? existing.startTime;
    const endTime = dto.endTime ?? existing.endTime;
    if (parseTimeToMinutes(endTime) <= parseTimeToMinutes(startTime)) {
      throw new BadRequestException('Schedule endTime must be after startTime');
    }

    const exclusiveSlot = dto.exclusiveSlot ?? existing.exclusiveSlot;
    const maxBookingsPerSlot = exclusiveSlot
      ? 1
      : (dto.maxBookingsPerSlot ?? existing.maxBookingsPerSlot);

    return this.prisma.templePoojaSchedule.update({
      where: { id: scheduleId },
      data: {
        ...(dto.scheduleType !== undefined ? { scheduleType: dto.scheduleType } : {}),
        ...(dto.daysOfWeek !== undefined
          ? { daysOfWeekJson: JSON.stringify(dto.daysOfWeek) }
          : {}),
        ...(dto.startDate !== undefined ? { startDate: buildIstDate(dto.startDate) } : {}),
        ...(dto.endDate !== undefined ? { endDate: buildIstDate(dto.endDate) } : {}),
        startTime,
        endTime,
        ...(dto.slotDurationMin !== undefined
          ? { slotDurationMin: dto.slotDurationMin }
          : {}),
        maxBookingsPerSlot,
        ...(dto.maxParticipantsPerSlot !== undefined
          ? { maxParticipantsPerSlot: dto.maxParticipantsPerSlot }
          : {}),
        exclusiveSlot,
        ...(dto.advanceMinHours !== undefined
          ? { advanceMinHours: dto.advanceMinHours }
          : {}),
        ...(dto.advanceMaxDays !== undefined
          ? { advanceMaxDays: dto.advanceMaxDays }
          : {}),
        ...(dto.cutoffMinutesBefore !== undefined
          ? { cutoffMinutesBefore: dto.cutoffMinutesBefore }
          : {}),
        ...(dto.specialPriceInr !== undefined
          ? { specialPriceInr: dto.specialPriceInr }
          : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
  }

  async deleteSchedule(templeId: number, scheduleId: number) {
    const existing = await this.prisma.templePoojaSchedule.findUnique({
      where: { id: scheduleId },
    });
    if (!existing || existing.templeId !== templeId) {
      throw new NotFoundException('Pooja schedule not found');
    }
    await this.prisma.templePoojaSchedule.delete({ where: { id: scheduleId } });
    return { deleted: true, id: scheduleId };
  }

  async listExceptions(templeId: number, serviceId: number) {
    await this.ensureServiceBelongsToTemple(templeId, serviceId);
    return this.prisma.templePoojaScheduleException.findMany({
      where: { templeId, serviceId },
      orderBy: [{ exceptionDate: 'asc' }],
    });
  }

  async createException(
    templeId: number,
    serviceId: number,
    dto: CreateScheduleExceptionDto,
  ) {
    await this.ensureServiceBelongsToTemple(templeId, serviceId);
    const exceptionDate = buildIstDate(dto.exceptionDate);

    const created = await this.prisma.templePoojaScheduleException.create({
      data: {
        templeId,
        serviceId,
        exceptionDate,
        exceptionType: dto.exceptionType,
        blockedSlotTime: dto.blockedSlotTime ?? null,
        reason: dto.reason ?? null,
      },
    });

    // Block already-generated matching slots when exception is a closure/block
    if (
      ['CLOSURE', 'CANCELLATION', 'PRIEST_UNAVAILABLE', 'MAINTENANCE'].includes(
        dto.exceptionType,
      )
    ) {
      await this.prisma.templePoojaSlot.updateMany({
        where: {
          templeId,
          serviceId,
          slotDate: exceptionDate,
          ...(dto.blockedSlotTime ? { startTime: dto.blockedSlotTime } : {}),
          status: { in: ['AVAILABLE', 'LIMITED'] },
        },
        data: { status: 'BLOCKED' },
      });
    }

    return created;
  }

  async deleteException(templeId: number, exceptionId: number) {
    const existing = await this.prisma.templePoojaScheduleException.findUnique({
      where: { id: exceptionId },
    });
    if (!existing || existing.templeId !== templeId) {
      throw new NotFoundException('Schedule exception not found');
    }
    await this.prisma.templePoojaScheduleException.delete({ where: { id: exceptionId } });
    return { deleted: true, id: exceptionId };
  }

  async generateSlots(
    templeId: number,
    serviceId: number,
    dto: GenerateSlotsDto,
  ) {
    await this.ensureServiceBelongsToTemple(templeId, serviceId);

    const fromYmd = dto.fromDate.slice(0, 10);
    const toYmd = dto.toDate.slice(0, 10);
    const fromDt = buildIstDate(fromYmd);
    const toDt = buildIstDate(toYmd);

    if (toDt < fromDt) {
      throw new BadRequestException('toDate must be on or after fromDate');
    }

    const diffDays = Math.round((toDt.getTime() - fromDt.getTime()) / (24 * 3600 * 1000)) + 1;
    if (diffDays > 60) {
      throw new BadRequestException('Slot generation window cannot exceed 60 days');
    }

    if (dto.assignedMembershipId !== undefined) {
      const membership = await this.prisma.templeMembership.findUnique({
        where: { id: dto.assignedMembershipId },
      });
      if (
        !membership ||
        membership.templeId !== templeId ||
        membership.status !== 'APPROVED'
      ) {
        throw new BadRequestException('Invalid temple membership for slot assignment');
      }
    }

    const schedules = await this.prisma.templePoojaSchedule.findMany({
      where: { templeId, serviceId, isActive: true },
    });
    if (schedules.length === 0) {
      throw new BadRequestException('No active schedules found for this pooja service');
    }

    const exceptions = await this.prisma.templePoojaScheduleException.findMany({
      where: {
        templeId,
        serviceId,
        exceptionDate: { gte: fromDt, lte: toDt },
      },
    });

    const createdSlots: Array<any> = [];
    let skippedExisting = 0;
    let skippedBlockedByException = 0;

    for (let dayOffset = 0; dayOffset < diffDays; dayOffset++) {
      const curDate = new Date(fromDt.getTime() + dayOffset * 24 * 3600 * 1000);
      const ymd = curDate.toISOString().slice(0, 10);
      const dow = getDayOfWeekIst(ymd);

      const dayExceptions = exceptions.filter(
        (ex) => ex.exceptionDate.toISOString().slice(0, 10) === ymd,
      );
      const fullDayBlocked = dayExceptions.some(
        (ex) =>
          !ex.blockedSlotTime &&
          ['CLOSURE', 'CANCELLATION', 'PRIEST_UNAVAILABLE', 'MAINTENANCE'].includes(
            ex.exceptionType,
          ),
      );
      if (fullDayBlocked) {
        skippedBlockedByException++;
        continue;
      }

      for (const schedule of schedules) {
        const schedStartYmd = schedule.startDate.toISOString().slice(0, 10);
        const schedEndYmd = schedule.endDate
          ? schedule.endDate.toISOString().slice(0, 10)
          : null;
        if (ymd < schedStartYmd || (schedEndYmd && ymd > schedEndYmd)) {
          continue;
        }

        if (schedule.scheduleType === 'SPECIAL_DATE' && ymd !== schedStartYmd) {
          continue;
        }

        if (schedule.scheduleType === 'RECURRING_WEEKDAYS') {
          let allowedDays: number[] = [];
          try {
            allowedDays = schedule.daysOfWeekJson
              ? JSON.parse(schedule.daysOfWeekJson)
              : [];
          } catch {
            allowedDays = [];
          }
          if (!allowedDays.includes(dow)) continue;
        }

        const startMin = parseTimeToMinutes(schedule.startTime);
        const endMin = parseTimeToMinutes(schedule.endTime);
        const dur = schedule.slotDurationMin;

        for (let cursor = startMin; cursor + dur <= endMin; cursor += dur) {
          const slotStartTime = formatMinutesToHHMM(cursor);
          const slotEndTime = formatMinutesToHHMM(cursor + dur);

          const slotBlocked = dayExceptions.some(
            (ex) =>
              ex.blockedSlotTime === slotStartTime &&
              ['CLOSURE', 'CANCELLATION', 'PRIEST_UNAVAILABLE', 'MAINTENANCE'].includes(
                ex.exceptionType,
              ),
          );
          if (slotBlocked) {
            skippedBlockedByException++;
            continue;
          }

          const existingSlot = await this.prisma.templePoojaSlot.findUnique({
            where: {
              serviceId_slotDate_startTime: {
                serviceId,
                slotDate: curDate,
                startTime: slotStartTime,
              },
            },
          });
          if (existingSlot) {
            skippedExisting++;
            continue;
          }

          const slot = await this.prisma.templePoojaSlot.create({
            data: {
              serviceId,
              templeId,
              scheduleId: schedule.id,
              slotDate: curDate,
              startTime: slotStartTime,
              endTime: slotEndTime,
              startAt: buildIstDateTime(ymd, slotStartTime),
              endAt: buildIstDateTime(ymd, slotEndTime),
              bookingCapacity: schedule.exclusiveSlot ? 1 : schedule.maxBookingsPerSlot,
              participantCapacity: schedule.maxParticipantsPerSlot,
              assignedMembershipId: dto.assignedMembershipId ?? null,
              status: 'AVAILABLE',
            },
          });
          createdSlots.push(slot);
        }
      }
    }

    return {
      generatedCount: createdSlots.length,
      skippedExisting,
      skippedBlockedByException,
      slots: createdSlots,
    };
  }

  async listDharmaKarthaSlots(
    templeId: number,
    serviceId?: number,
    fromDate?: string,
    toDate?: string,
  ) {
    await this.ensureTempleExists(templeId);
    return this.prisma.templePoojaSlot.findMany({
      where: {
        templeId,
        ...(serviceId ? { serviceId } : {}),
        ...(fromDate || toDate
          ? {
              slotDate: {
                ...(fromDate ? { gte: buildIstDate(fromDate) } : {}),
                ...(toDate ? { lte: buildIstDate(toDate) } : {}),
              },
            }
          : {}),
      },
      include: {
        service: { select: { id: true, name: true, pricingModel: true } },
        assignedMembership: {
          include: { user: { select: { id: true, fullName: true } } },
        },
      },
      orderBy: [{ slotDate: 'asc' }, { startTime: 'asc' }],
    });
  }

  async updateSlot(templeId: number, slotId: number, dto: UpdateSlotDto) {
    const slot = await this.prisma.templePoojaSlot.findUnique({ where: { id: slotId } });
    if (!slot || slot.templeId !== templeId) {
      throw new NotFoundException('Temple pooja slot not found');
    }

    if (dto.assignedMembershipId !== undefined) {
      const membership = await this.prisma.templeMembership.findUnique({
        where: { id: dto.assignedMembershipId },
      });
      if (
        !membership ||
        membership.templeId !== templeId ||
        membership.status !== 'APPROVED'
      ) {
        throw new BadRequestException('Invalid temple membership for slot assignment');
      }

      const overlappingSlot = await this.prisma.templePoojaSlot.findFirst({
        where: {
          id: { not: slotId },
          templeId,
          assignedMembershipId: dto.assignedMembershipId,
          status: { notIn: ['CANCELLED', 'BLOCKED'] },
          startAt: { lt: slot.endAt },
          endAt: { gt: slot.startAt },
        },
      });
      if (overlappingSlot) {
        throw new ConflictException(
          'Staff member is already assigned to an overlapping slot',
        );
      }
    }

    if (
      dto.bookingCapacity !== undefined &&
      dto.bookingCapacity < slot.reservedBookings
    ) {
      throw new BadRequestException(
        'bookingCapacity cannot be reduced below currently reserved bookings',
      );
    }

    if (
      dto.participantCapacity !== undefined &&
      dto.participantCapacity < slot.reservedParticipants
    ) {
      throw new BadRequestException(
        'participantCapacity cannot be reduced below currently reserved participants',
      );
    }

    return this.prisma.templePoojaSlot.update({
      where: { id: slotId },
      data: {
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.bookingCapacity !== undefined
          ? { bookingCapacity: dto.bookingCapacity }
          : {}),
        ...(dto.participantCapacity !== undefined
          ? { participantCapacity: dto.participantCapacity }
          : {}),
        ...(dto.assignedMembershipId !== undefined
          ? { assignedMembershipId: dto.assignedMembershipId }
          : {}),
      },
    });
  }

  // ============================================================================
  // PUBLIC CATALOGUE, DETAIL & AVAILABILITY ENDPOINTS
  // ============================================================================

  async listPublicTempleServices(
    templeId: number,
    query: {
      categoryId?: number;
      deliveryType?: string;
      pricingModel?: string;
      search?: string;
      lang?: string;
    },
  ) {
    const temple = await this.prisma.temple.findUnique({ where: { id: templeId } });
    if (!temple || !['PUBLISHED', 'APPROVED'].includes(temple.status)) {
      throw new NotFoundException('Approved temple not found');
    }

    const services = await this.prisma.templePoojaService.findMany({
      where: {
        templeId,
        status: 'PUBLISHED',
        ...(query.categoryId ? { categoryId: query.categoryId } : {}),
        ...(query.deliveryType ? { deliveryType: query.deliveryType } : {}),
        ...(query.pricingModel ? { pricingModel: query.pricingModel } : {}),
        ...(query.search
          ? {
              OR: [
                { name: { contains: query.search } },
                { deityName: { contains: query.search } },
                { shortDescription: { contains: query.search } },
              ],
            }
          : {}),
      },
      include: { category: true },
      orderBy: [{ category: { displayOrder: 'asc' } }, { id: 'asc' }],
    });

    return services.map((s) => this.mapPublicService(s, query.lang));
  }

  async getPublicServiceDetail(templeId: number, serviceId: number, lang?: string) {
    const temple = await this.prisma.temple.findUnique({ where: { id: templeId } });
    if (!temple || !['PUBLISHED', 'APPROVED'].includes(temple.status)) {
      throw new NotFoundException('Approved temple not found');
    }

    const service = await this.prisma.templePoojaService.findUnique({
      where: { id: serviceId },
      include: {
        category: true,
        template: true,
        schedules: { where: { isActive: true } },
      },
    });

    if (!service || service.templeId !== templeId || service.status !== 'PUBLISHED') {
      throw new NotFoundException('Published pooja service not found');
    }

    return {
      ...this.mapPublicService(service, lang),
      temple: {
        id: temple.id,
        name: temple.name,
        city: temple.city,
        state: temple.state,
      },
    };
  }

  async getPublicServiceAvailability(
    templeId: number,
    serviceId: number,
    fromDate?: string,
    toDate?: string,
  ) {
    await this.ensurePublicPublishedService(templeId, serviceId);

    const todayYmd = new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);
    const startDt = buildIstDate(fromDate || todayYmd);
    const endDt = buildIstDate(
      toDate ||
        new Date(startDt.getTime() + 30 * 24 * 3600 * 1000).toISOString().slice(0, 10),
    );

    const slots = await this.prisma.templePoojaSlot.findMany({
      where: {
        templeId,
        serviceId,
        slotDate: { gte: startDt, lte: endDt },
        status: { in: ['AVAILABLE', 'LIMITED'] },
      },
      orderBy: [{ slotDate: 'asc' }, { startTime: 'asc' }],
    });

    const exceptions = await this.prisma.templePoojaScheduleException.findMany({
      where: {
        templeId,
        serviceId,
        exceptionDate: { gte: startDt, lte: endDt },
      },
    });

    const dateMap = new Map<
      string,
      {
        date: string;
        availableSlotsCount: number;
        totalRemainingBookings: number;
        totalRemainingParticipants: number;
      }
    >();

    for (const slot of slots) {
      const ymd = slot.slotDate.toISOString().slice(0, 10);
      const isBlocked = exceptions.some(
        (ex) =>
          ex.exceptionDate.toISOString().slice(0, 10) === ymd &&
          (!ex.blockedSlotTime || ex.blockedSlotTime === slot.startTime) &&
          ['CLOSURE', 'CANCELLATION', 'PRIEST_UNAVAILABLE', 'MAINTENANCE'].includes(
            ex.exceptionType,
          ),
      );
      if (isBlocked) continue;

      const remBookings = Math.max(0, slot.bookingCapacity - slot.reservedBookings);
      const remParticipants = Math.max(
        0,
        slot.participantCapacity - slot.reservedParticipants,
      );
      if (remBookings <= 0 || remParticipants <= 0) continue;

      const existing = dateMap.get(ymd) ?? {
        date: ymd,
        availableSlotsCount: 0,
        totalRemainingBookings: 0,
        totalRemainingParticipants: 0,
      };
      existing.availableSlotsCount += 1;
      existing.totalRemainingBookings += remBookings;
      existing.totalRemainingParticipants += remParticipants;
      dateMap.set(ymd, existing);
    }

    return {
      templeId,
      serviceId,
      fromDate: startDt.toISOString().slice(0, 10),
      toDate: endDt.toISOString().slice(0, 10),
      dates: Array.from(dateMap.values()),
    };
  }

  async getPublicServiceSlots(templeId: number, serviceId: number, dateStr: string) {
    await this.ensurePublicPublishedService(templeId, serviceId);
    const slotDate = buildIstDate(dateStr);

    const exceptions = await this.prisma.templePoojaScheduleException.findMany({
      where: { templeId, serviceId, exceptionDate: slotDate },
    });

    const fullDayBlocked = exceptions.some(
      (ex) =>
        !ex.blockedSlotTime &&
        ['CLOSURE', 'CANCELLATION', 'PRIEST_UNAVAILABLE', 'MAINTENANCE'].includes(
          ex.exceptionType,
        ),
    );
    if (fullDayBlocked) {
      return [];
    }

    const slots = await this.prisma.templePoojaSlot.findMany({
      where: {
        templeId,
        serviceId,
        slotDate,
        status: { notIn: ['BLOCKED', 'CANCELLED', 'COMPLETED'] },
      },
      include: { schedule: { select: { specialPriceInr: true } } },
      orderBy: [{ startTime: 'asc' }],
    });

    return slots
      .filter((slot) => {
        return !exceptions.some(
          (ex) =>
            ex.blockedSlotTime === slot.startTime &&
            ['CLOSURE', 'CANCELLATION', 'PRIEST_UNAVAILABLE', 'MAINTENANCE'].includes(
              ex.exceptionType,
            ),
        );
      })
      .map((slot) => {
        const remainingBookings = Math.max(
          0,
          slot.bookingCapacity - slot.reservedBookings,
        );
        const remainingParticipants = Math.max(
          0,
          slot.participantCapacity - slot.reservedParticipants,
        );
        return {
          ...slot,
          remainingBookings,
          remainingParticipants,
          isBookable:
            ['AVAILABLE', 'LIMITED'].includes(slot.status) &&
            remainingBookings > 0 &&
            remainingParticipants > 0,
        };
      });
  }

  // ============================================================================
  // HELPERS
  // ============================================================================

  async ensureTempleExists(templeId: number) {
    const temple = await this.prisma.temple.findUnique({ where: { id: templeId } });
    if (!temple) throw new NotFoundException('Temple not found');
    return temple;
  }

  async ensureServiceBelongsToTemple(templeId: number, serviceId: number) {
    const service = await this.prisma.templePoojaService.findUnique({
      where: { id: serviceId },
    });
    if (!service || service.templeId !== templeId) {
      throw new NotFoundException('Temple pooja service not found');
    }
    return service;
  }

  async ensurePublicPublishedService(templeId: number, serviceId: number) {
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
    return { temple, service };
  }

  private mapPublicService(service: any, lang?: string) {
    return {
      ...service,
      basePriceInr: Number(service.basePriceInr),
      additionalChargesInr: Number(service.additionalChargesInr),
      taxRatePercent: Number(service.taxRatePercent),
      name:
        resolveTranslatedText(service.translationsJson, lang, 'name', service.name) ||
        service.name,
      shortDescription: resolveTranslatedText(
        service.translationsJson,
        lang,
        'shortDescription',
        service.shortDescription,
      ),
      description: resolveTranslatedText(
        service.translationsJson,
        lang,
        'description',
        service.description,
      ),
      significance: resolveTranslatedText(
        service.translationsJson,
        lang,
        'significance',
        service.significance,
      ),
    };
  }
}
