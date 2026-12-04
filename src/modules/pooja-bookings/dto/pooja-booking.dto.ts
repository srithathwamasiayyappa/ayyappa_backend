import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export const POOJA_DELIVERY_TYPES = [
  'IN_PERSON_POOJA',
  'SANKALPAM_ARCHANA',
  'SPECIAL_SEVA',
  'ABHISHEKAM',
  'HOMAM',
  'VAHANA_POOJA',
  'FESTIVAL_BOOKING',
] as const;

export const POOJA_PRICING_MODELS = [
  'FREE',
  'FIXED',
  'PER_PARTICIPANT',
  'FAMILY_PACKAGE',
] as const;

export const POOJA_SERVICE_STATUSES = [
  'DRAFT',
  'PENDING_REVIEW',
  'PUBLISHED',
  'INACTIVE',
  'SUSPENDED',
  'ARCHIVED',
] as const;

export const POOJA_SCHEDULE_TYPES = [
  'RECURRING_DAILY',
  'RECURRING_WEEKDAYS',
  'SPECIAL_DATE',
] as const;

export const POOJA_EXCEPTION_TYPES = [
  'CLOSURE',
  'CANCELLATION',
  'PRIEST_UNAVAILABLE',
  'MAINTENANCE',
  'FESTIVAL_OVERRIDE',
] as const;

export class CreatePoojaCategoryDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  code!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  slug!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  displayOrder?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  translationsJson?: string;
}

export class UpdatePoojaCategoryDto {
  @IsOptional()
  @IsString()
  @MaxLength(150)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  displayOrder?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  translationsJson?: string;
}

export class CreatePoojaTemplateDto {
  @IsInt()
  @Min(1)
  categoryId!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  slug!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  deityName?: string;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(720)
  defaultDurationMin?: number;

  @IsOptional()
  @IsIn(POOJA_DELIVERY_TYPES)
  defaultDeliveryType?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  significance?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  translationsJson?: string;
}

export class UpdatePoojaTemplateDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  categoryId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  deityName?: string;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(720)
  defaultDurationMin?: number;

  @IsOptional()
  @IsIn(POOJA_DELIVERY_TYPES)
  defaultDeliveryType?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  significance?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  translationsJson?: string;
}

export class CreateTemplePoojaServiceDto {
  @IsInt()
  @Min(1)
  categoryId!: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  templateId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  slug?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  deityName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  shortDescription?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  significance?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  imageUrl?: string;

  @IsOptional()
  @IsIn(POOJA_DELIVERY_TYPES)
  deliveryType?: string;

  @IsOptional()
  @IsIn(POOJA_PRICING_MODELS)
  pricingModel?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  basePriceInr?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  additionalChargesInr?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  taxRatePercent?: number;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(720)
  durationMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  minParticipants?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  maxParticipants?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(240)
  reportingTimeMinutes?: number;

  @IsOptional()
  @IsString()
  arrivalInstructions?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  dressCode?: string;

  @IsOptional()
  @IsString()
  materialsIncluded?: string;

  @IsOptional()
  @IsString()
  materialsRequired?: string;

  @IsOptional()
  @IsBoolean()
  requiresGotram?: boolean;

  @IsOptional()
  @IsBoolean()
  requiresNakshatram?: boolean;

  @IsOptional()
  @IsString()
  cancellationPolicy?: string;

  @IsOptional()
  @IsString()
  reschedulingPolicy?: string;

  @IsOptional()
  @IsBoolean()
  requiresApproval?: boolean;

  @IsOptional()
  @IsIn(POOJA_SERVICE_STATUSES)
  status?: string;

  @IsOptional()
  @IsString()
  translationsJson?: string;
}

export class UpdateTemplePoojaServiceDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  categoryId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  deityName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  shortDescription?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  significance?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  imageUrl?: string;

  @IsOptional()
  @IsIn(POOJA_DELIVERY_TYPES)
  deliveryType?: string;

  @IsOptional()
  @IsIn(POOJA_PRICING_MODELS)
  pricingModel?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  basePriceInr?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  additionalChargesInr?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  taxRatePercent?: number;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(720)
  durationMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  minParticipants?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  maxParticipants?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(240)
  reportingTimeMinutes?: number;

  @IsOptional()
  @IsString()
  arrivalInstructions?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  dressCode?: string;

  @IsOptional()
  @IsString()
  materialsIncluded?: string;

  @IsOptional()
  @IsString()
  materialsRequired?: string;

  @IsOptional()
  @IsBoolean()
  requiresGotram?: boolean;

  @IsOptional()
  @IsBoolean()
  requiresNakshatram?: boolean;

  @IsOptional()
  @IsString()
  cancellationPolicy?: string;

  @IsOptional()
  @IsString()
  reschedulingPolicy?: string;

  @IsOptional()
  @IsBoolean()
  requiresApproval?: boolean;

  @IsOptional()
  @IsIn(['DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'INACTIVE', 'ARCHIVED'])
  status?: string;

  @IsOptional()
  @IsString()
  translationsJson?: string;
}

export class CreatePoojaScheduleDto {
  @IsOptional()
  @IsIn(POOJA_SCHEDULE_TYPES)
  scheduleType?: string;

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  daysOfWeek?: number[];

  @IsDateString()
  startDate!: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsString()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/, { message: 'startTime must be HH:MM' })
  startTime!: string;

  @IsString()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/, { message: 'endTime must be HH:MM' })
  endTime!: string;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(720)
  slotDurationMin?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(200)
  maxBookingsPerSlot?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  maxParticipantsPerSlot?: number;

  @IsOptional()
  @IsBoolean()
  exclusiveSlot?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(720)
  advanceMinHours?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  advanceMaxDays?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1440)
  cutoffMinutesBefore?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  specialPriceInr?: number;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  timezone?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdatePoojaScheduleDto {
  @IsOptional()
  @IsIn(POOJA_SCHEDULE_TYPES)
  scheduleType?: string;

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  daysOfWeek?: number[];

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/)
  startTime?: string;

  @IsOptional()
  @IsString()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/)
  endTime?: string;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(720)
  slotDurationMin?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(200)
  maxBookingsPerSlot?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  maxParticipantsPerSlot?: number;

  @IsOptional()
  @IsBoolean()
  exclusiveSlot?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(720)
  advanceMinHours?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  advanceMaxDays?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1440)
  cutoffMinutesBefore?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  specialPriceInr?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateScheduleExceptionDto {
  @IsDateString()
  exceptionDate!: string;

  @IsIn(POOJA_EXCEPTION_TYPES)
  exceptionType!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  blockedSlotTime?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class GenerateSlotsDto {
  @IsDateString()
  fromDate!: string;

  @IsDateString()
  toDate!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  assignedMembershipId?: number;
}

export class UpdateSlotDto {
  @IsOptional()
  @IsIn(['AVAILABLE', 'BLOCKED', 'CANCELLED'])
  status?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(200)
  bookingCapacity?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  participantCapacity?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  assignedMembershipId?: number;
}

export class BookingParticipantDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  fullName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(25)
  phoneNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  gotram?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  nakshatram?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  rashi?: string;

  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

export class QuoteBookingDto {
  @IsInt()
  @Min(1)
  templeId!: number;

  @IsInt()
  @Min(1)
  serviceId!: number;

  @IsInt()
  @Min(1)
  slotId!: number;

  @IsInt()
  @Min(1)
  @Max(100)
  participantCount!: number;
}

export class HoldSlotDto {
  @IsInt()
  @Min(1)
  templeId!: number;

  @IsInt()
  @Min(1)
  serviceId!: number;

  @IsInt()
  @Min(1)
  slotId!: number;

  @IsInt()
  @Min(1)
  @Max(100)
  participantCount!: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  idempotencyKey?: string;
}

export class CreatePoojaBookingDto {
  @IsInt()
  @Min(1)
  templeId!: number;

  @IsInt()
  @Min(1)
  serviceId!: number;

  @IsInt()
  @Min(1)
  slotId!: number;

  @IsInt()
  @Min(1)
  @Max(100)
  participantCount!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  idempotencyKey!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  holdBookingId?: number;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => BookingParticipantDto)
  participants!: BookingParticipantDto[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  sankalpamNote?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  specialInstructions?: string;

  @IsBoolean()
  termsAccepted!: boolean;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  expectedTotalAmountInr?: number;
}

export class CancelBookingDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

export class RescheduleBookingDto {
  @IsInt()
  @Min(1)
  newSlotId!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class DharmaKarthaApproveBookingDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  assignedMembershipId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class DharmaKarthaRejectBookingDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

export class DharmaKarthaAssignStaffDto {
  @IsInt()
  @Min(1)
  membershipId!: number;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class DharmaKarthaCompleteBookingDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class AdminModerateServiceDto {
  @IsIn(['PUBLISHED', 'SUSPENDED', 'ARCHIVED', 'PENDING_REVIEW'])
  status!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class UpdatePoojaFeatureFlagsDto {
  @IsOptional()
  @IsBoolean()
  pooja_booking_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  pooja_slot_hold_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  pooja_reschedule_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  pooja_paid_booking_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  pooja_catalogue_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  pooja_free_booking_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  pooja_manual_payment_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  temple_payment_accounts_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  devotee_kyc_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  pooja_payment_website_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  pooja_payment_android_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  pooja_payment_ios_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  pooja_remote_paid_service_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  pooja_digital_paid_content_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  pooja_refunds_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  product_catalogue_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  product_free_reservation_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  product_paid_reservation_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  prasadam_reservation_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  event_registration_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  event_paid_registration_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  qr_checkin_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  public_reviews_enabled?: boolean;
}
