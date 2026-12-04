import {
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
} from 'class-validator';

export const PRODUCT_TYPES = [
  'PHYSICAL_PRODUCT',
  'FRESH_PRASADAM',
  'PACKAGED_PRASADAM',
  'POOJA_KIT',
  'PUBLICATION',
  'FESTIVAL_ITEM',
] as const;

export const PRODUCT_UNITS = ['PIECE', 'PACKET', 'KG', 'KIT'] as const;
export const PRODUCT_PRICING_MODELS = ['FREE', 'FIXED', 'PER_UNIT'] as const;
export const PRODUCT_STATUSES = [
  'DRAFT',
  'PENDING_REVIEW',
  'PUBLISHED',
  'INACTIVE',
  'SUSPENDED',
  'ARCHIVED',
] as const;

export const MOVEMENT_TYPES = [
  'STOCK_IN',
  'RESERVATION_HOLD',
  'RESERVATION_RELEASE',
  'PICKUP_COMPLETED',
  'RETURN',
  'DAMAGE',
  'EXPIRY',
  'CORRECTION',
  'RECALL',
] as const;

export const STAFF_PERMISSIONS = [
  'BOOKING_OPERATOR',
  'PAYMENT_VERIFIER',
  'INVENTORY_OPERATOR',
  'EVENT_COORDINATOR',
  'PRIEST',
  'CHECKIN_OPERATOR',
  'SUPPORT_OPERATOR',
  'CONTENT_EDITOR',
  'VIEWER',
] as const;

export class CreateProductCategoryDto {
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
  @IsInt()
  @Min(1)
  parentId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  imageUrl?: string;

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

export class CreateTempleProductDto {
  @IsInt()
  @Min(1)
  categoryId!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  slug?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  sku?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  imageUrl?: string;

  @IsOptional()
  @IsIn(PRODUCT_TYPES)
  productType?: string;

  @IsOptional()
  @IsIn(PRODUCT_UNITS)
  unit?: string;

  @IsOptional()
  @IsIn(PRODUCT_PRICING_MODELS)
  pricingModel?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  priceInr?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  maxQuantityPerDevotee?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  initialStock?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  lowStockThreshold?: number;

  @IsOptional()
  @IsBoolean()
  isPrasadam?: boolean;

  @IsOptional()
  @IsString()
  ingredients?: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  allergens?: string;

  @IsOptional()
  @IsString()
  pickupInstructions?: string;

  @IsOptional()
  @IsIn(PRODUCT_STATUSES)
  status?: string;

  @IsOptional()
  @IsString()
  translationsJson?: string;
}

export class UpdateTempleProductDto {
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
  description?: string;

  @IsOptional()
  @IsIn(PRODUCT_PRICING_MODELS)
  pricingModel?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  priceInr?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  maxQuantityPerDevotee?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  lowStockThreshold?: number;

  @IsOptional()
  @IsString()
  pickupInstructions?: string;

  @IsOptional()
  @IsIn(['DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'INACTIVE', 'ARCHIVED'])
  status?: string;
}

export class CreatePrasadamBatchDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  batchCode!: string;

  @IsOptional()
  @IsDateString()
  preparedAt?: string;

  @IsOptional()
  @IsDateString()
  expiresAt?: string;

  @IsInt()
  @Min(1)
  quantity!: number;
}

export class RecordInventoryMovementDto {
  @IsIn(MOVEMENT_TYPES)
  movementType!: string;

  @IsInt()
  quantity!: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  batchId?: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  reason!: string;
}

export class QuoteProductReservationDto {
  @IsInt()
  @Min(1)
  templeId!: number;

  @IsInt()
  @Min(1)
  productId!: number;

  @IsInt()
  @Min(1)
  @Max(100)
  quantity!: number;
}

export class CreateProductReservationDto {
  @IsInt()
  @Min(1)
  templeId!: number;

  @IsInt()
  @Min(1)
  productId!: number;

  @IsInt()
  @Min(1)
  @Max(100)
  quantity!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  idempotencyKey!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  pickupDate!: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  pickupWindow?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  batchId?: number;
}

export class UpdateReservationStatusDto {
  @IsIn(['CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'COLLECTED', 'CANCELLED'])
  status!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class RegisterEventDto {
  @IsInt()
  @Min(1)
  @Max(20)
  participantCount!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  idempotencyKey!: string;

  @IsOptional()
  @IsArray()
  participants?: Array<{ fullName: string; phone?: string }>;
}

export class UpdateStaffPermissionsDto {
  @IsOptional()
  @IsIn(['OWNER', 'ADMINISTRATOR', 'EDITOR', 'VIEWER'])
  role?: string;

  @IsOptional()
  @IsArray()
  @IsIn(STAFF_PERMISSIONS, { each: true })
  permissions?: string[];

  @IsOptional()
  @IsIn(['APPROVED', 'SUSPENDED', 'REVOKED'])
  status?: string;
}

export class CreateStaffScheduleDto {
  @IsInt()
  @Min(1)
  membershipId!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  scheduleDate!: string;

  @IsString()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/)
  startTime!: string;

  @IsString()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/)
  endTime!: string;

  @IsOptional()
  @IsIn(['SHIFT', 'LEAVE', 'UNAVAILABLE'])
  scheduleType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class GenerateAccessPassDto {
  @IsIn(['POOJA_BOOKING', 'EVENT_REGISTRATION', 'PRODUCT_RESERVATION'])
  resourceType!: string;

  @IsInt()
  @Min(1)
  resourceId!: number;
}

export class CheckInQrDto {
  @IsOptional()
  @IsString()
  passCode?: string;

  @IsOptional()
  @IsString()
  qrToken?: string;
}

export class CreateTempleReviewDto {
  @IsInt()
  @Min(1)
  templeId!: number;

  @IsOptional()
  @IsIn(['TEMPLE', 'POOJA_BOOKING', 'EVENT_REGISTRATION', 'PRODUCT_RESERVATION'])
  resourceType?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  resourceId?: number;

  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  comment!: string;
}

export class ModerateReviewDto {
  @IsIn(['PUBLISHED', 'REJECTED', 'HIDDEN', 'REMOVED'])
  status!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(400)
  reason!: string;
}

export class CreateSupportTicketDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  templeId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  resourceType?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  resourceId?: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  subject!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  category?: string;

  @IsOptional()
  @IsIn(['LOW', 'MEDIUM', 'HIGH'])
  priority?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(3000)
  message!: string;
}

export class ReplySupportTicketDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(3000)
  message!: string;

  @IsOptional()
  @IsIn(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'])
  status?: string;
}
