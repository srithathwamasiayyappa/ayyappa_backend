import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { UpdatePoojaFeatureFlagsDto } from './dto/pooja-booking.dto';

export interface PoojaFeatureFlags {
  pooja_booking_enabled: boolean;
  pooja_slot_hold_enabled: boolean;
  pooja_reschedule_enabled: boolean;
  pooja_paid_booking_enabled: boolean;
  pooja_catalogue_enabled: boolean;
  pooja_free_booking_enabled: boolean;
  pooja_manual_payment_enabled: boolean;
  temple_payment_accounts_enabled: boolean;
  devotee_kyc_enabled: boolean;
  pooja_payment_website_enabled: boolean;
  pooja_payment_android_enabled: boolean;
  pooja_payment_ios_enabled: boolean;
  pooja_remote_paid_service_enabled: boolean;
  pooja_digital_paid_content_enabled: boolean;
  pooja_refunds_enabled: boolean;
  product_catalogue_enabled: boolean;
  product_free_reservation_enabled: boolean;
  product_paid_reservation_enabled: boolean;
  prasadam_reservation_enabled: boolean;
  event_registration_enabled: boolean;
  event_paid_registration_enabled: boolean;
  qr_checkin_enabled: boolean;
  public_reviews_enabled: boolean;
}

const DEFAULT_FLAGS: PoojaFeatureFlags = {
  pooja_booking_enabled: true,
  pooja_slot_hold_enabled: true,
  pooja_reschedule_enabled: true,
  pooja_paid_booking_enabled: false,
  pooja_catalogue_enabled: true,
  pooja_free_booking_enabled: true,
  pooja_manual_payment_enabled: false,
  temple_payment_accounts_enabled: false,
  devotee_kyc_enabled: false,
  pooja_payment_website_enabled: false,
  pooja_payment_android_enabled: false,
  pooja_payment_ios_enabled: false,
  pooja_remote_paid_service_enabled: false,
  pooja_digital_paid_content_enabled: false,
  pooja_refunds_enabled: false,
  product_catalogue_enabled: true,
  product_free_reservation_enabled: true,
  product_paid_reservation_enabled: false,
  prasadam_reservation_enabled: true,
  event_registration_enabled: true,
  event_paid_registration_enabled: false,
  qr_checkin_enabled: true,
  public_reviews_enabled: false,
};

@Injectable()
export class PoojaFeatureFlagsService {
  constructor(private readonly prisma: PrismaService) {}

  async getFlags(): Promise<PoojaFeatureFlags> {
    const keys = Object.keys(DEFAULT_FLAGS) as Array<keyof PoojaFeatureFlags>;
    const rows = await this.prisma.appSetting.findMany({
      where: { key: { in: keys } },
    });

    const map = new Map<string, string>(rows.map((r) => [r.key, r.value]));
    const result = { ...DEFAULT_FLAGS };
    for (const key of keys) {
      result[key] = this.parseBool(map.get(key), DEFAULT_FLAGS[key]);
    }
    return result;
  }

  async updateFlags(
    dto: UpdatePoojaFeatureFlagsDto,
    adminId: number,
    ipAddress?: string,
  ): Promise<PoojaFeatureFlags> {
    const keys = Object.keys(DEFAULT_FLAGS) as Array<keyof PoojaFeatureFlags>;
    for (const key of keys) {
      const val = (dto as any)[key];
      if (val === undefined) continue;
      await this.prisma.appSetting.upsert({
        where: { key },
        update: { value: String(val) },
        create: {
          key,
          value: String(val),
          description: `Pooja & M5 feature flag (${key})`,
        },
      });
    }

    await this.prisma.adminAuditLog.create({
      data: {
        adminId,
        action: 'UPDATE_POOJA_FEATURE_FLAGS',
        targetType: 'app_settings',
        targetId: 'pooja_feature_flags',
        detailsJson: JSON.stringify(dto),
        ipAddress: ipAddress || null,
      },
    });

    return this.getFlags();
  }

  async assertBookingEnabled(): Promise<PoojaFeatureFlags> {
    const flags = await this.getFlags();
    if (!flags.pooja_booking_enabled) {
      throw new ForbiddenException('Pooja booking is currently disabled');
    }
    return flags;
  }

  async assertSlotHoldEnabled(): Promise<PoojaFeatureFlags> {
    const flags = await this.assertBookingEnabled();
    if (!flags.pooja_slot_hold_enabled) {
      throw new ForbiddenException('Pooja slot hold is currently disabled');
    }
    return flags;
  }

  async assertRescheduleEnabled(): Promise<PoojaFeatureFlags> {
    const flags = await this.getFlags();
    if (!flags.pooja_reschedule_enabled) {
      throw new ForbiddenException('Pooja booking rescheduling is currently disabled');
    }
    return flags;
  }

  async assertManualPaymentEnabled(platform?: string): Promise<PoojaFeatureFlags> {
    const flags = await this.getFlags();
    if (!flags.pooja_paid_booking_enabled || !flags.pooja_manual_payment_enabled) {
      throw new ForbiddenException('Manual pooja payment is currently disabled');
    }
    if (platform) {
      const p = platform.toLowerCase();
      if (p === 'ios' && !flags.pooja_payment_ios_enabled) {
        throw new ForbiddenException('Pooja payment is disabled on iOS');
      }
      if (p === 'android' && !flags.pooja_payment_android_enabled) {
        throw new ForbiddenException('Pooja payment is disabled on Android');
      }
      if (p === 'web' && !flags.pooja_payment_website_enabled) {
        throw new ForbiddenException('Pooja payment is disabled on Website');
      }
    }
    return flags;
  }

  async assertRefundsEnabled(): Promise<PoojaFeatureFlags> {
    const flags = await this.getFlags();
    if (!flags.pooja_refunds_enabled) {
      throw new ForbiddenException('Manual refund requests are currently disabled');
    }
    return flags;
  }

  private parseBool(raw: string | undefined, fallback: boolean): boolean {
    if (raw === undefined || raw === null) return fallback;
    const normalized = String(raw).trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
    return fallback;
  }
}
