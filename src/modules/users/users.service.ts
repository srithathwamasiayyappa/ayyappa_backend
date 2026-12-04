import { Injectable, NotFoundException, BadRequestException, ConflictException, UnauthorizedException, ServiceUnavailableException, Optional } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { KeyedOtpManager } from '../auth/keyed-otp.manager';
import { Msg91Service } from '../auth/msg91.service';
import { FirebaseAuthService } from '../auth/firebase-auth.service';
import { EmailOtpService } from '../../common/email/email-otp.service';
import { normalizeMobileNumber, getPhoneLookupVariants } from '../../common/utils/phone.util';
import { validatePasswordPolicy, hashPassword, verifyPassword, persistUserPassword } from '../../common/security/password.util';
import { decodeAndValidateBase64Image } from '../../common/security/upload-validator';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly firebaseAuthService?: FirebaseAuthService,
  ) {}

  /**
   * Calculate profile completion percentage based on devotional attributes
   */
  calculateCompletionPercentage(user: any): number {
    let score = 0;
    if (user.fullName && user.fullName.trim().length > 0) score += 20;
    if (user.phoneNumber && user.phoneNumber.trim().length > 0) score += 20;
    if (user.dateOfBirth) score += 10;
    if (user.gender && user.gender.trim().length > 0) score += 10;
    if (user.rashiId) score += 10;
    if (user.nakshatraId) score += 10;
    if (user.city || user.state || user.pincode) score += 10;
    if (user.profileImageUrl && user.profileImageUrl.trim().length > 0) score += 10;
    return Math.min(score, 100);
  }

  /**
   * Fetch Devotee Profile with Rashi, Nakshatram and Completion Statistics
   */
  async getProfile(userId: number, lang = 'te') {
    let user = await this.prisma.appUser.findUnique({
      where: { id: userId },
      include: {
        rashi: {
          include: {
            translations: {
              where: { language: { code: lang } },
            },
          },
        },
        nakshatra: {
          include: {
            translations: {
              where: { language: { code: lang } },
            },
          },
        },
      },
    });

    if (!user) {
      return null;
    }

    const completionPercentage = this.calculateCompletionPercentage(user);
    const rashiName = user.rashi?.translations[0]?.name || user.rashi?.code || null;
    const nakshatraName = user.nakshatra?.translations[0]?.name || user.nakshatra?.code || null;

    // Format devotee since date
    const createdAt = new Date(user.createdAt);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const devoteeSince = `${months[createdAt.getMonth()]} ${createdAt.getFullYear()}`;

    return {
      id: user.id,
      phoneNumber: user.phoneNumber,
      email: user.email,
      fullName: user.fullName,
      preferredLang: user.preferredLang,
      dateOfBirth: user.dateOfBirth ? user.dateOfBirth.toISOString().split('T')[0] : null,
      gender: user.gender,
      rashiId: user.rashiId,
      rashiName,
      nakshatraId: user.nakshatraId,
      nakshatraName,
      profileImageUrl: user.profileImageUrl,
      addressLine: user.addressLine,
      state: user.state,
      district: user.district,
      city: user.city,
      pincode: user.pincode,
      devotionalUpdatesEnabled: user.devotionalUpdatesEnabled,
      profileOnboardingStatus: user.profileOnboardingStatus,
      profileCompletedAt: user.profileCompletedAt,
      completionPercentage,
      devoteeSince,
      isVerifiedPhone: Boolean(user.phoneNumber),
    };
  }

  /**
   * Update Devotee Profile
   */
  async updateProfile(userId: number, dto: any) {
    try {
      let user = await this.prisma.appUser.findUnique({
        where: { id: userId },
      });

      if (!user) {
        throw new BadRequestException('Devotee user not found.');
      }

      const targetUserId = user.id;
      const updateData: any = {};

      if (dto.fullName !== undefined) updateData.fullName = dto.fullName.trim();
      // Protect verified login identifiers from direct generic profile overwrite
      if (dto.email !== undefined && !(user as any).emailVerified) {
        updateData.email = dto.email ? String(dto.email).trim().toLowerCase() : null;
        updateData.emailVerified = false;
      }
      if (dto.phoneNumber !== undefined && dto.phoneNumber && !(user as any).mobileVerified && !user.phoneNumber) {
        const norm = normalizeMobileNumber(dto.phoneNumber);
        updateData.phoneNumber = norm.canonicalE164;
        updateData.mobileVerified = false;
      }
      if (dto.profileImageUrl !== undefined) {
        updateData.profileImageUrl = dto.profileImageUrl ? dto.profileImageUrl.trim() : null;
      }
      if (dto.gender !== undefined) {
        updateData.gender = dto.gender ? String(dto.gender).trim() : null;
      }
      if (dto.addressLine !== undefined) updateData.addressLine = dto.addressLine;
      if (dto.state !== undefined) updateData.state = dto.state;
      if (dto.district !== undefined) updateData.district = dto.district;
      if (dto.city !== undefined) updateData.city = dto.city;
      if (dto.pincode !== undefined) updateData.pincode = dto.pincode;
      if (dto.preferredLang !== undefined) updateData.preferredLang = dto.preferredLang;
      if (dto.devotionalUpdatesEnabled !== undefined) {
        updateData.devotionalUpdatesEnabled = Boolean(dto.devotionalUpdatesEnabled);
      }

      if (dto.dateOfBirth !== undefined) {
        if (!dto.dateOfBirth) {
          updateData.dateOfBirth = null;
        } else {
          let dateObj: Date | null = null;
          if (dto.dateOfBirth instanceof Date) {
            dateObj = !isNaN(dto.dateOfBirth.getTime()) ? dto.dateOfBirth : null;
          } else if (typeof dto.dateOfBirth === 'string') {
            const raw = dto.dateOfBirth.trim();
            // Handle ISO YYYY-MM-DD
            if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
              dateObj = new Date(raw.split('T')[0] + 'T00:00:00.000Z');
            } else {
              const monthsShort = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
              const parts = raw.split(/[\s\-\/]+/);
              if (parts.length === 3) {
                const p0 = parseInt(parts[0], 10);
                const mIdx = isNaN(Number(parts[1]))
                  ? monthsShort.indexOf(parts[1].toLowerCase().slice(0, 3))
                  : parseInt(parts[1], 10) - 1;
                const p2 = parseInt(parts[2], 10);

                if (p2 > 1000 && !isNaN(p0) && mIdx >= 0) {
                  // DD Mon YYYY
                  dateObj = new Date(Date.UTC(p2, mIdx, p0));
                } else if (p0 > 1000 && !isNaN(p2) && mIdx >= 0) {
                  // YYYY Mon DD
                  dateObj = new Date(Date.UTC(p0, mIdx, p2));
                }
              }
              if (!dateObj || isNaN(dateObj.getTime())) {
                const fallbackParsed = new Date(raw);
                if (!isNaN(fallbackParsed.getTime())) {
                  dateObj = fallbackParsed;
                }
              }
            }
          }
          updateData.dateOfBirth = dateObj && !isNaN(dateObj.getTime()) ? dateObj : null;
        }
      }

      if (dto.rashiId !== undefined) {
        updateData.rashiId = dto.rashiId ? Number(dto.rashiId) : null;
      }

      if (dto.nakshatraId !== undefined) {
        updateData.nakshatraId = dto.nakshatraId ? Number(dto.nakshatraId) : null;
      }

      if (dto.profileOnboardingStatus) {
        updateData.profileOnboardingStatus = dto.profileOnboardingStatus;
        if (dto.profileOnboardingStatus === 'COMPLETED' || dto.profileOnboardingStatus === 'SKIPPED') {
          updateData.profileCompletedAt = new Date();
        }
      }

      try {
        await this.prisma.appUser.update({
          where: { id: targetUserId },
          data: updateData,
        });
      } catch (err: any) {
        if (err.code === 'P2002') {
          delete updateData.phoneNumber;
          delete updateData.email;
          await this.prisma.appUser.update({
            where: { id: targetUserId },
            data: updateData,
          });
        } else {
          throw err;
        }
      }

      return this.getProfile(targetUserId, dto.lang || user.preferredLang || 'te');
    } catch (topErr: any) {
      console.error('[UsersService] Error during updateProfile:', topErr?.message || topErr);
      throw new BadRequestException(topErr?.message || 'Failed to update devotee profile in database.');
    }
  }

  /**
   * Upload Profile Photo (Base64 JPEG/PNG)
   */
  async uploadProfilePhoto(
    userId: number,
    base64Image: string,
    extra?: { email?: string; phoneNumber?: string; fullName?: string },
  ) {
    if (!base64Image) {
      throw new BadRequestException('Image data is required.');
    }

    const user = userId > 0
      ? await this.prisma.appUser.findUnique({ where: { id: userId } })
      : null;

    if (!user) {
      throw new BadRequestException('Devotee user not found.');
    }
    const targetUserId = user.id;

    // Validate image magic bytes (JPEG/PNG/WebP only) & max 5MB
    const { buffer, image } = decodeAndValidateBase64Image(base64Image, 5 * 1024 * 1024);

    const uploadsRoot = fs.existsSync(path.join(process.cwd(), 'apps', 'api', 'uploads'))
      ? path.join(process.cwd(), 'apps', 'api', 'uploads')
      : path.resolve(process.cwd(), 'uploads');
    const uploadsDir = path.join(uploadsRoot, 'profiles');
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }

    const filename = `profile_${targetUserId}_${crypto.randomUUID()}.${image.ext}`;
    const filePath = path.join(uploadsDir, filename);
    fs.writeFileSync(filePath, buffer);

    const relativeUrl = `/uploads/profiles/${filename}`;

    await this.prisma.appUser.update({
      where: { id: targetUserId },
      data: { profileImageUrl: relativeUrl },
    });

    return {
      success: true,
      profileImageUrl: relativeUrl,
      relativeUrl,
      profile: await this.getProfile(targetUserId, user.preferredLang || 'te'),
    };
  }

  private async ensureDeletionColumns() {
    try {
      await this.prisma.$queryRawUnsafe(`
        ALTER TABLE \`app_users\`
        ADD COLUMN IF NOT EXISTS \`deletion_requested\` TINYINT(1) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS \`deletion_requested_at\` DATETIME NULL,
        ADD COLUMN IF NOT EXISTS \`deletion_reason\` VARCHAR(500) NULL
      `);
    } catch {
      // Ignore if columns already exist or MySQL version doesn't support IF NOT EXISTS
      const cols = [
        'ADD COLUMN `deletion_requested` TINYINT(1) NOT NULL DEFAULT 0',
        'ADD COLUMN `deletion_requested_at` DATETIME NULL',
        'ADD COLUMN `deletion_reason` VARCHAR(500) NULL',
      ];
      for (const colDef of cols) {
        try {
          await this.prisma.$queryRawUnsafe(`ALTER TABLE \`app_users\` ${colDef}`);
        } catch {}
      }
    }
  }

  /**
   * Submit Account Deletion Request with OTP Verification
   */
  async sendDeletionEmailOtp(userId: number) {
    const user = await this.prisma.appUser.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new NotFoundException('User profile not found.');
    }

    const rawEmail = (user.email || (user.phoneNumber && user.phoneNumber.includes('@') ? user.phoneNumber : '') || '').trim().toLowerCase();
    if (!rawEmail || !rawEmail.includes('@')) {
      throw new BadRequestException('Email address is not added to your profile. Please add your email first.');
    }

    const cooldownRemaining = KeyedOtpManager.getRemainingCooldown(rawEmail);
    if (cooldownRemaining > 0) {
      throw new BadRequestException(`Please wait ${cooldownRemaining} seconds before requesting a new OTP.`);
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    KeyedOtpManager.saveChallenge(rawEmail, otp);
    await EmailOtpService.sendDeletionOtpEmail(rawEmail, otp, user.fullName);

    return {
      success: true,
      message: 'Verification OTP sent to your registered email.',
      email: rawEmail,
    };
  }

  private async hasVerifiedEmailOrMobile(userId: number, user: any): Promise<boolean> {
    if (
      Boolean(user?.mobileVerified || user?.mobile_verified) ||
      Boolean(user?.emailVerified || user?.email_verified)
    ) {
      return true;
    }

    try {
      const rows: any[] = await this.prisma.$queryRawUnsafe(
        'SELECT email_verified, mobile_verified FROM app_users WHERE id = ? LIMIT 1',
        userId,
      );
      if (rows?.[0] && (Number(rows[0].email_verified) === 1 || Number(rows[0].mobile_verified) === 1)) {
        return true;
      }
    } catch {
      // Ignore if column/query differs
    }

    if (user?.email || user?.phoneNumber) {
      try {
        const verifiedIdentity = await (this.prisma as any).authIdentity?.findFirst?.({
          where: {
            userId,
            provider: { in: ['GOOGLE', 'APPLE', 'EMAIL', 'PHONE'] },
          },
          select: { id: true },
        });
        if (verifiedIdentity) return true;
      } catch {
        // Ignore if authIdentity table is unavailable
      }
    }

    return false;
  }

  async createUserPassword(userId: number, password: string, confirmPassword: string) {
    validatePasswordPolicy(password, confirmPassword);
    const user = await this.prisma.appUser.findUnique({ where: { id: userId } });
    if (!user || user.isDeleted) {
      throw new NotFoundException('User profile not found.');
    }
    const isContactVerified = await this.hasVerifiedEmailOrMobile(userId, user);
    if (!isContactVerified) {
      throw new BadRequestException(
        'Please verify either your email address or mobile number before setting a password.',
      );
    }
    const { hash, algo } = await hashPassword(password);
    await persistUserPassword(this.prisma, userId, hash, algo);
    return { success: true, message: 'Password created successfully.' };
  }

  async changeUserPassword(
    userId: number,
    currentPassword: string | undefined,
    newPassword: string,
    confirmPassword: string,
    currentSessionId?: string,
  ) {
    validatePasswordPolicy(newPassword, confirmPassword);
    const user = await this.prisma.appUser.findUnique({ where: { id: userId } });
    if (!user || user.isDeleted) {
      throw new NotFoundException('User profile not found.');
    }
    const isContactVerified = await this.hasVerifiedEmailOrMobile(userId, user);
    if (!isContactVerified) {
      throw new BadRequestException(
        'Please verify either your email address or mobile number before updating your password.',
      );
    }
    if (user.passwordHash) {
      if (!currentPassword) {
        throw new BadRequestException('Current password is required.');
      }
      const valid = await verifyPassword(currentPassword, user.passwordHash);
      if (!valid) {
        throw new UnauthorizedException('Current password is incorrect.');
      }
    }
    const { hash, algo } = await hashPassword(newPassword);
    await persistUserPassword(this.prisma, userId, hash, algo);
    if (this.prisma.userSession?.updateMany) {
      try {
        await this.prisma.userSession.updateMany({
          where: {
            userId,
            revokedAt: null,
            ...(currentSessionId ? { id: { not: currentSessionId } } : {}),
          },
          data: { revokedAt: new Date() },
        });
      } catch {
        // Ignore session revocation failure if table/column differs
      }
    }
    return { success: true, message: 'Password updated successfully.' };
  }

  async requestPasswordUpdateOtp(
    userId: number,
    channel: 'EMAIL' | 'MOBILE',
    rawIdentifier?: string,
  ) {
    const user = await this.prisma.appUser.findUnique({ where: { id: userId } });
    if (!user || user.isDeleted) {
      throw new NotFoundException('User profile not found.');
    }

    const targetChannel = String(channel || '').toUpperCase() === 'MOBILE' ? 'MOBILE' : 'EMAIL';

    if (targetChannel === 'EMAIL') {
      const cleanEmail = String(rawIdentifier || user.email || '').trim().toLowerCase();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        throw new BadRequestException('Please enter a valid email address.');
      }
      const key = `pw_auth:${userId}:EMAIL`;
      const cooldown = KeyedOtpManager.getRemainingCooldown(key);
      if (cooldown > 0) {
        throw new BadRequestException(`Please wait ${cooldown}s before requesting another OTP.`);
      }
      const otp = String(crypto.randomInt(100000, 999999));
      KeyedOtpManager.saveChallenge(key, `${cleanEmail}|${otp}`);
      await EmailOtpService.sendPasswordRecoveryOtpEmail(cleanEmail, otp, user.fullName || 'Devotee');
      return {
        success: true,
        channel: 'EMAIL',
        identifier: cleanEmail,
        message: `OTP sent to ${cleanEmail}.`,
      };
    }

    const candidateMobile = String(rawIdentifier || user.phoneNumber || '').trim();
    const normalized = normalizeMobileNumber(candidateMobile);
    const key = `pw_auth:${userId}:MOBILE`;
    const cooldown = KeyedOtpManager.getRemainingCooldown(key);
    if (cooldown > 0) {
      throw new BadRequestException(`Please wait ${cooldown}s before requesting another OTP.`);
    }

    if (process.env.MSG91_AUTH_KEY) {
      const msg91Res = await Msg91Service.sendOtp(normalized.national10);
      if (!msg91Res.success) {
        throw new BadRequestException(msg91Res.message || 'Unable to send mobile OTP.');
      }
      KeyedOtpManager.saveChallenge(key, `${normalized.canonicalE164}|MSG91`);
      return {
        success: true,
        channel: 'MOBILE',
        identifier: normalized.canonicalE164,
        message: `OTP sent to +91 ${normalized.national10}.`,
      };
    }

    const otp = String(crypto.randomInt(100000, 999999));
    KeyedOtpManager.saveChallenge(key, `${normalized.canonicalE164}|${otp}`);
    return {
      success: true,
      channel: 'MOBILE',
      identifier: normalized.canonicalE164,
      message: `OTP sent to +91 ${normalized.national10}.`,
      ...(process.env.NODE_ENV !== 'production' ? { demoOtp: otp } : {}),
    };
  }

  async verifyPasswordUpdateOtp(
    userId: number,
    channel: 'EMAIL' | 'MOBILE',
    rawIdentifier: string | undefined,
    otp: string,
  ) {
    const user = await this.prisma.appUser.findUnique({ where: { id: userId } });
    if (!user || user.isDeleted) {
      throw new NotFoundException('User profile not found.');
    }

    const trimmedOtp = String(otp || '').trim();
    if (trimmedOtp.length !== 6) {
      throw new BadRequestException('Please enter a valid 6-digit OTP.');
    }

    const targetChannel = String(channel || '').toUpperCase() === 'MOBILE' ? 'MOBILE' : 'EMAIL';
    const key = `pw_auth:${userId}:${targetChannel}`;

    if (targetChannel === 'EMAIL') {
      const cleanEmail = String(rawIdentifier || user.email || '').trim().toLowerCase();
      const check = KeyedOtpManager.verify(key, `${cleanEmail}|${trimmedOtp}`);
      if (!check.valid) {
        throw new BadRequestException(check.reason || 'Invalid or expired Email OTP.');
      }
      if (!user.email || user.email.toLowerCase() === cleanEmail) {
        await this.prisma
          .$executeRawUnsafe(
            'UPDATE app_users SET email = COALESCE(email, ?), email_verified = 1 WHERE id = ?',
            cleanEmail,
            userId,
          )
          .catch(() => {});
      }
    } else {
      const candidateMobile = String(rawIdentifier || user.phoneNumber || '').trim();
      const normalized = normalizeMobileNumber(candidateMobile);
      if (process.env.MSG91_AUTH_KEY) {
        const msg91Verify = await Msg91Service.verifyOtp(normalized.national10, trimmedOtp);
        if (!msg91Verify.verified) {
          throw new BadRequestException(msg91Verify.message || 'Invalid or expired Mobile OTP.');
        }
      } else {
        const check = KeyedOtpManager.verify(key, `${normalized.canonicalE164}|${trimmedOtp}`);
        if (!check.valid) {
          throw new BadRequestException(check.reason || 'Invalid or expired Mobile OTP.');
        }
      }
      if (!user.phoneNumber || user.phoneNumber === normalized.canonicalE164) {
        await this.prisma
          .$executeRawUnsafe(
            'UPDATE app_users SET phone_number = COALESCE(phone_number, ?), mobile_verified = 1 WHERE id = ?',
            normalized.canonicalE164,
            userId,
          )
          .catch(() => {});
      }
    }

    KeyedOtpManager.saveChallenge(`pw_verified:${userId}`, 'VERIFIED');
    return {
      success: true,
      verified: true,
      channel: targetChannel,
      message: `${targetChannel === 'EMAIL' ? 'Email' : 'Mobile'} OTP verified. You can now set your password.`,
    };
  }

  async saveVerifiedPassword(
    userId: number,
    password: string,
    confirmPassword: string,
  ) {
    validatePasswordPolicy(password, confirmPassword);
    const user = await this.prisma.appUser.findUnique({ where: { id: userId } });
    if (!user || user.isDeleted) {
      throw new NotFoundException('User profile not found.');
    }

    const verifiedCheck = KeyedOtpManager.verify(`pw_verified:${userId}`, 'VERIFIED');
    if (!verifiedCheck.valid) {
      throw new BadRequestException('Please verify your Email or Mobile OTP first before saving your password.');
    }

    const { hash, algo } = await hashPassword(password);
    await persistUserPassword(this.prisma, userId, hash, algo);
    return {
      success: true,
      message: user.passwordHash ? 'Password updated successfully.' : 'Password created successfully.',
    };
  }

  async requestMobileLinkOtp(userId: number, rawPhoneNumber: string) {
    const normalized = normalizeMobileNumber(rawPhoneNumber);
    const existingOwner = await this.prisma.appUser.findFirst({
      where: {
        phoneNumber: { in: normalized.variants },
        id: { not: userId },
      },
      select: { id: true },
    });
    if (existingOwner) {
      throw new ConflictException('This mobile number cannot be linked to your account.');
    }

    const challengeKey = `mobile_link:${userId}:${normalized.canonicalE164}`;
    const cooldown = KeyedOtpManager.getRemainingCooldown(challengeKey);
    if (cooldown > 0) {
      throw new BadRequestException(`Please wait ${cooldown} seconds before requesting a new OTP.`);
    }

    const isMsg91Active = Boolean(process.env.MSG91_AUTH_KEY || process.env.SMS_API_KEY);
    if (isMsg91Active) {
      const msg91Result = await Msg91Service.sendOtp(normalized.national10);
      if (!msg91Result.success) {
        throw new BadRequestException(msg91Result.message);
      }
    } else if (process.env.NODE_ENV === 'production') {
      throw new ServiceUnavailableException('SMS verification gateway is not configured.');
    } else {
      const otp = crypto.randomInt(100000, 1000000).toString();
      KeyedOtpManager.saveChallenge(challengeKey, otp);
    }

    return {
      success: true,
      message: 'Verification OTP sent to the mobile number.',
      phoneNumber: normalized.canonicalE164,
    };
  }

  async verifyAndLinkMobile(userId: number, rawPhoneNumber: string, otp: string, firebaseIdToken?: string) {
    const normalized = normalizeMobileNumber(rawPhoneNumber);
    const existingOwner = await this.prisma.appUser.findFirst({
      where: {
        phoneNumber: { in: normalized.variants },
        id: { not: userId },
      },
      select: { id: true },
    });
    if (existingOwner) {
      throw new ConflictException('This mobile number cannot be linked to your account.');
    }

    const challengeKey = `mobile_link:${userId}:${normalized.canonicalE164}`;
    const trimmedOtp = String(otp || '').trim();
    const isMsg91Active = Boolean(process.env.MSG91_AUTH_KEY || process.env.SMS_API_KEY);
    if (firebaseIdToken && firebaseIdToken.trim()) {
      if (!this.firebaseAuthService) {
        throw new ServiceUnavailableException('Firebase Phone verification is not available.');
      }
      const verified = await this.firebaseAuthService.verifyFirebaseIdToken(firebaseIdToken.trim());
      if (verified.cleanPhone !== normalized.national10) {
        throw new BadRequestException('Verified mobile number does not match the entered number.');
      }
    } else if (isMsg91Active) {
      const msg91Verify = await Msg91Service.verifyOtp(normalized.national10, trimmedOtp);
      if (!msg91Verify.verified) {
        throw new BadRequestException(msg91Verify.message || 'Invalid or expired OTP code.');
      }
    } else {
      const localVerify = KeyedOtpManager.verify(challengeKey, trimmedOtp);
      if (!localVerify.valid) {
        throw new BadRequestException(localVerify.reason || 'Invalid or expired OTP code.');
      }
    }

    await (this.prisma as any).ensureAppUserVerificationColumns?.();
    try {
      await this.prisma.appUser.update({
        where: { id: userId },
        data: {
          phoneNumber: normalized.canonicalE164,
          mobileVerified: true,
        } as any,
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        throw new ConflictException('This mobile number cannot be linked to your account.');
      }
      await this.prisma.appUser.update({
        where: { id: userId },
        data: { phoneNumber: normalized.canonicalE164 },
      });
    }
    await this.prisma
      .$executeRawUnsafe('UPDATE app_users SET mobile_verified = 1 WHERE id = ?', userId)
      .catch(() => {});

    const dynamicKey = crypto.randomBytes(16).toString('hex');
    return {
      success: true,
      verified: true,
      dynamicKey,
      message: 'Mobile number verified and linked to your account.',
      phoneNumber: normalized.canonicalE164,
      verifiedMobile: normalized.canonicalE164,
      mobileVerified: true,
      verifiedOtp: trimmedOtp,
      verifiedKycOtp: trimmedOtp,
    };
  }

  async requestEmailLinkOtp(userId: number, rawEmailInput: string) {
    const cleanEmail = String(rawEmailInput || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new BadRequestException('Please enter a valid email address.');
    }

    const existingOwner = await this.prisma.appUser.findFirst({
      where: {
        email: cleanEmail,
        id: { not: userId },
      },
      select: { id: true },
    });
    if (existingOwner) {
      throw new ConflictException('This email address cannot be linked to your account.');
    }

    const challengeKey = `email_link:${userId}:${cleanEmail}`;
    const cooldown = KeyedOtpManager.getRemainingCooldown(challengeKey);
    if (cooldown > 0) {
      throw new BadRequestException(`Please wait ${cooldown} seconds before requesting a new OTP.`);
    }

    const user = await this.prisma.appUser.findUnique({ where: { id: userId }, select: { fullName: true } });
    const otp = crypto.randomInt(100000, 1000000).toString();
    KeyedOtpManager.saveChallenge(challengeKey, otp);
    await EmailOtpService.sendEmailVerificationOtpEmail(cleanEmail, otp, user?.fullName);

    return {
      success: true,
      message: 'Verification OTP sent to your email address.',
      email: cleanEmail,
    };
  }

  async verifyAndLinkEmail(userId: number, rawEmailInput: string, otp: string) {
    const cleanEmail = String(rawEmailInput || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new BadRequestException('Please enter a valid email address.');
    }

    const existingOwner = await this.prisma.appUser.findFirst({
      where: {
        email: cleanEmail,
        id: { not: userId },
      },
      select: { id: true },
    });
    if (existingOwner) {
      throw new ConflictException('This email address cannot be linked to your account.');
    }

    const challengeKey = `email_link:${userId}:${cleanEmail}`;
    const localVerify = KeyedOtpManager.verify(challengeKey, String(otp || '').trim());
    if (!localVerify.valid) {
      throw new BadRequestException(localVerify.reason || 'Invalid or expired OTP code.');
    }

    await (this.prisma as any).ensureAppUserVerificationColumns?.();
    try {
      await this.prisma.appUser.update({
        where: { id: userId },
        data: {
          email: cleanEmail,
          emailVerified: true,
        } as any,
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        throw new ConflictException('This email address cannot be linked to your account.');
      }
      await this.prisma.appUser.update({
        where: { id: userId },
        data: { email: cleanEmail },
      });
    }
    await this.prisma
      .$executeRawUnsafe('UPDATE app_users SET email_verified = 1 WHERE id = ?', userId)
      .catch(() => {});

    const dynamicKey = crypto.randomBytes(16).toString('hex');
    const verifiedOtp = String(otp || '').trim();
    return {
      success: true,
      verified: true,
      dynamicKey,
      message: 'Email address verified and linked to your account.',
      email: cleanEmail,
      verifiedEmail: cleanEmail,
      emailVerified: true,
      verifiedOtp,
      verifiedKycOtp: verifiedOtp,
    };
  }

  async getLinkedAccounts(userId: number) {
    const user = await this.prisma.appUser.findUnique({
      where: { id: userId },
      include: { socialAccounts: true },
    });
    if (!user || user.isDeleted) {
      throw new NotFoundException('User profile not found.');
    }

    const socialAccounts = (user as any).socialAccounts || [];
    const googleLinked = Boolean(
      user.googleId ||
      socialAccounts.some((s: any) => String(s.provider || '').toUpperCase() === 'GOOGLE'),
    );
    const appleLinked = Boolean(
      (user as any).appleId ||
      socialAccounts.some((s: any) => String(s.provider || '').toUpperCase() === 'APPLE'),
    );

    return {
      success: true,
      linkedAccounts: {
        mobile: {
          value: user.phoneNumber || null,
          verified: Boolean((user as any).mobileVerified),
        },
        email: {
          value: user.email || null,
          verified: Boolean((user as any).emailVerified),
        },
        password: {
          configured: Boolean(user.passwordHash),
          updatedAt: (user as any).passwordUpdatedAt || null,
        },
        google: {
          connected: googleLinked,
        },
        apple: {
          connected: appleLinked,
        },
      },
    };
  }

  async unlinkProvider(userId: number, provider: 'google' | 'apple', sessionId?: string) {
    if (sessionId && this.prisma.userSession?.findUnique) {
      const currentSession = await this.prisma.userSession.findUnique({ where: { id: sessionId } });
      if (!currentSession || currentSession.userId !== userId || currentSession.revokedAt) {
        throw new UnauthorizedException('Session is no longer valid. Please sign in again.');
      }
      let originalAuthTime = currentSession.createdAt ? new Date(currentSession.createdAt).getTime() : Date.now();
      if (currentSession.sessionFamilyId && this.prisma.userSession?.findFirst) {
        const rootSession = await this.prisma.userSession.findFirst({
          where: { sessionFamilyId: currentSession.sessionFamilyId, userId },
          orderBy: { createdAt: 'asc' },
        });
        if (rootSession?.createdAt) {
          originalAuthTime = new Date(rootSession.createdAt).getTime();
        }
      }
      if (Date.now() - originalAuthTime > 30 * 60 * 1000) {
        throw new UnauthorizedException('Recent authentication required before unlinking a login provider.');
      }
    }

    const user = await this.prisma.appUser.findUnique({
      where: { id: userId },
      include: { socialAccounts: true },
    });
    if (!user || user.isDeleted) {
      throw new NotFoundException('User profile not found.');
    }

    const socialAccounts = (user as any).socialAccounts || [];
    const hasGoogle = Boolean(
      user.googleId || socialAccounts.some((s: any) => String(s.provider || '').toUpperCase() === 'GOOGLE'),
    );
    const hasApple = Boolean(
      (user as any).appleId || socialAccounts.some((s: any) => String(s.provider || '').toUpperCase() === 'APPLE'),
    );
    const hasVerifiedMobile = Boolean(user.phoneNumber && (user as any).mobileVerified);
    const hasVerifiedEmailPassword = Boolean(user.email && (user as any).emailVerified && user.passwordHash);

    const remainingMethods =
      (hasVerifiedMobile ? 1 : 0) +
      (hasVerifiedEmailPassword ? 1 : 0) +
      (provider !== 'google' && hasGoogle ? 1 : 0) +
      (provider !== 'apple' && hasApple ? 1 : 0);

    if (remainingMethods < 1) {
      throw new BadRequestException(
        'Cannot unlink your last usable login method. Please verify a mobile number or set an email and password first.',
      );
    }

    if (provider === 'google') {
      await this.prisma.appUser.update({
        where: { id: userId },
        data: { googleId: null },
      });
      if (this.prisma.socialAuthAccount?.deleteMany) {
        await this.prisma.socialAuthAccount.deleteMany({
          where: { userId, provider: 'GOOGLE' },
        });
      }
    } else {
      await this.prisma.appUser.update({
        where: { id: userId },
        data: { appleId: null } as any,
      });
      if (this.prisma.socialAuthAccount?.deleteMany) {
        await this.prisma.socialAuthAccount.deleteMany({
          where: { userId, provider: 'APPLE' },
        });
      }
    }

    return this.getLinkedAccounts(userId);
  }

  async getActiveSessions(userId: number, currentSessionId?: string) {
    if (!this.prisma.userSession?.findMany) {
      return { success: true, sessions: [] };
    }
    const sessions = await this.prisma.userSession.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        deviceName: true,
        platform: true,
        lastUsedAt: true,
        createdAt: true,
        expiresAt: true,
      },
    });
    return {
      success: true,
      sessions: sessions.map((s: any) => ({
        ...s,
        isCurrent: Boolean(currentSessionId && s.id === currentSessionId),
      })),
    };
  }

  async revokeUserSession(userId: number, targetSessionId: string) {
    if (!this.prisma.userSession?.updateMany) {
      return { success: true };
    }
    await this.prisma.userSession.updateMany({
      where: { id: targetSessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { success: true, message: 'Session revoked successfully.' };
  }

  async logoutAllUserSessions(userId: number) {
    if (!this.prisma.userSession?.updateMany) {
      return { success: true };
    }
    await this.prisma.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { success: true, message: 'Logged out from all devices successfully.' };
  }

  async requestAccountDeletion(userId: number, otp: string, reason?: string) {
    const user = await this.prisma.appUser.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new NotFoundException('User profile not found.');
    }

    const rawEmail = (user.email || (user.phoneNumber && user.phoneNumber.includes('@') ? user.phoneNumber : '') || '').trim().toLowerCase();

    if (!rawEmail || !rawEmail.includes('@')) {
      throw new BadRequestException('Email address is not added to your profile. Please add your email first.');
    }

    const trimmedOtp = otp.trim();
    const localVerify = KeyedOtpManager.verify(rawEmail, trimmedOtp);
    if (!localVerify.valid) {
      throw new BadRequestException(localVerify.reason || 'Invalid or expired OTP code.');
    }

    // Revoke all active user sessions on deletion request
    try {
      await this.prisma.userSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    } catch {}

    // Ensure deletion columns exist on live MariaDB before updating
    await this.ensureDeletionColumns();

    const safeReason = (reason || 'User requested account removal via mobile application.').trim().slice(0, 500);
    const now = new Date();

    // Mark deletion request on user record in MariaDB
    let updated: any = user;
    try {
      updated = await this.prisma.appUser.update({
        where: { id: userId },
        data: {
          deletionRequested: true,
          deletionRequestedAt: now,
          deletionReason: safeReason,
        },
      });
    } catch (updateErr: any) {
      // Fallback: update MySQL columns directly via raw SQL if cPanel Prisma Client is out of sync
      try {
        await this.prisma.$executeRawUnsafe(
          'UPDATE `app_users` SET `deletion_requested` = 1, `deletion_requested_at` = ?, `deletion_reason` = ? WHERE `id` = ?',
          now,
          safeReason,
          userId,
        );
        updated = {
          ...user,
          deletionRequested: true,
          deletionRequestedAt: now,
          deletionReason: safeReason,
        };
      } catch (rawErr: any) {
        try {
          updated = await this.prisma.appUser.update({
            where: { id: userId },
            data: {
              isSuspended: true,
            },
          });
        } catch (fallbackErr: any) {
          throw new BadRequestException(
            'Unable to process account deletion request at this time. Please try again.'
          );
        }
      }
    }

    // Write audit log for administrator review
    try {
      await this.prisma.adminAuditLog.create({
        data: {
          action: 'USER_DELETION_REQUESTED',
          targetType: 'APP_USER',
          targetId: String(userId),
          detailsJson: JSON.stringify({
            userId,
            phone: user.phoneNumber,
            fullName: user.fullName,
            reason: reason || 'User requested account removal via mobile application.',
            requestedAt: new Date().toISOString(),
          }),
        },
      });
    } catch {}

    return {
      success: true,
      message: 'Account deletion request verified and submitted for administrative review.',
      data: {
        userId: updated.id,
        deletionRequested: updated.deletionRequested,
        deletionRequestedAt: updated.deletionRequestedAt,
      },
    };
  }

  private async ensureBookmarksTable() {
    try {
      await this.prisma.$queryRawUnsafe(`
        CREATE TABLE IF NOT EXISTS \`user_bookmarks\` (
          \`id\` INT AUTO_INCREMENT PRIMARY KEY,
          \`user_id\` INT NOT NULL,
          \`item_id\` VARCHAR(100) NOT NULL,
          \`item_type\` VARCHAR(50) NOT NULL,
          \`title\` VARCHAR(255) NOT NULL,
          \`subtitle\` VARCHAR(255) NULL,
          \`thumbnail_url\` VARCHAR(500) NULL,
          \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
          INDEX (\`user_id\`),
          UNIQUE KEY \`user_item_unique\` (\`user_id\`, \`item_id\`, \`item_type\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `);
    } catch (e) {
      console.warn('[UsersService] ensureBookmarksTable note:', e);
    }
  }

  async getBookmarks(userId: number) {
    await this.ensureBookmarksTable();
    try {
      const rows: any = await this.prisma.$queryRawUnsafe(
        'SELECT * FROM `user_bookmarks` WHERE `user_id` = ? ORDER BY `id` DESC',
        userId,
      );
      if (Array.isArray(rows)) {
        return rows.map((r) => ({
          id: r.item_id || String(r.id),
          dbId: r.id,
          title: r.title,
          subtitle: r.subtitle || undefined,
          category: r.item_type,
          thumbnailUrl: r.thumbnail_url || undefined,
          createdAt: r.created_at,
        }));
      }
    } catch (e) {
      console.warn('[UsersService] getBookmarks error:', e);
    }
    return [];
  }

  async addBookmark(userId: number, body: { itemId: string; itemType: string; title: string; subtitle?: string; thumbnailUrl?: string }) {
    await this.ensureBookmarksTable();
    if (!body.itemId || !body.title) {
      throw new BadRequestException('itemId and title are required for bookmark');
    }
    const itemType = body.itemType || 'temple';
    await this.prisma.$queryRawUnsafe(
      `INSERT INTO \`user_bookmarks\` (\`user_id\`, \`item_id\`, \`item_type\`, \`title\`, \`subtitle\`, \`thumbnail_url\`)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE \`title\` = VALUES(\`title\`), \`subtitle\` = VALUES(\`subtitle\`), \`thumbnail_url\` = VALUES(\`thumbnail_url\`)`,
      userId,
      body.itemId,
      itemType,
      body.title,
      body.subtitle || null,
      body.thumbnailUrl || null,
    );
    return { success: true, message: 'Bookmark saved successfully.' };
  }

  async removeBookmark(userId: number, bookmarkId: string) {
    await this.ensureBookmarksTable();
    const numId = parseInt(bookmarkId, 10);
    if (!isNaN(numId)) {
      await this.prisma.$queryRawUnsafe(
        'DELETE FROM `user_bookmarks` WHERE `user_id` = ? AND (`id` = ? OR `item_id` = ?)',
        userId,
        numId,
        bookmarkId,
      );
    } else {
      await this.prisma.$queryRawUnsafe(
        'DELETE FROM `user_bookmarks` WHERE `user_id` = ? AND `item_id` = ?',
        userId,
        bookmarkId,
      );
    }
    return { success: true, message: 'Bookmark removed successfully.' };
  }

  async toggleBookmark(
    userId: number,
    body: { itemId: string; itemType: string; title: string; subtitle?: string; thumbnailUrl?: string }
  ) {
    await this.ensureBookmarksTable();
    if (!body.itemId || !body.title) {
      throw new BadRequestException('itemId and title are required for bookmark');
    }
    const itemType = body.itemType || 'general';

    const existing: any = await this.prisma.$queryRawUnsafe(
      'SELECT id FROM `user_bookmarks` WHERE `user_id` = ? AND `item_id` = ? LIMIT 1',
      userId,
      body.itemId,
    );

    if (Array.isArray(existing) && existing.length > 0) {
      await this.prisma.$queryRawUnsafe(
        'DELETE FROM `user_bookmarks` WHERE `user_id` = ? AND `item_id` = ?',
        userId,
        body.itemId,
      );
      return { success: true, isBookmarked: false, message: 'Bookmark removed successfully.' };
    } else {
      await this.prisma.$queryRawUnsafe(
        `INSERT INTO \`user_bookmarks\` (\`user_id\`, \`item_id\`, \`item_type\`, \`title\`, \`subtitle\`, \`thumbnail_url\`)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE \`title\` = VALUES(\`title\`), \`subtitle\` = VALUES(\`subtitle\`), \`thumbnail_url\` = VALUES(\`thumbnail_url\`)`,
        userId,
        body.itemId,
        itemType,
        body.title,
        body.subtitle || null,
        body.thumbnailUrl || null,
      );
      return { success: true, isBookmarked: true, message: 'Bookmark added successfully.' };
    }
  }

  async checkBookmark(userId: number, itemId: string) {
    if (!userId || !itemId) {
      return { success: true, isBookmarked: false };
    }
    await this.ensureBookmarksTable();
    const rows: any = await this.prisma.$queryRawUnsafe(
      'SELECT id FROM `user_bookmarks` WHERE `user_id` = ? AND `item_id` = ? LIMIT 1',
      userId,
      itemId,
    );
    const isBookmarked = Array.isArray(rows) && rows.length > 0;
    return { success: true, isBookmarked };
  }

  async getPreferences(userId: number) {
    const user = await this.prisma.appUser.findUnique({
      where: { id: userId },
      select: {
        preferredLang: true,
        devotionalUpdatesEnabled: true,
      },
    });
    return {
      preferredLang: user?.preferredLang || 'te',
      devotionalUpdatesEnabled: user?.devotionalUpdatesEnabled ?? true,
    };
  }

  async updatePreferences(userId: number, prefs: { preferredLang?: string; devotionalUpdatesEnabled?: boolean }) {
    const data: any = {};
    if (prefs.preferredLang) data.preferredLang = prefs.preferredLang;
    if (prefs.devotionalUpdatesEnabled !== undefined) data.devotionalUpdatesEnabled = Boolean(prefs.devotionalUpdatesEnabled);

    const updated = await this.prisma.appUser.update({
      where: { id: userId },
      data,
      select: {
        preferredLang: true,
        devotionalUpdatesEnabled: true,
      },
    });
    return {
      success: true,
      message: 'App preferences updated successfully.',
      data: updated,
    };
  }

  async getFavoriteTemples(userId: number) {
    const favs = await this.prisma.templeFavorite.findMany({
      where: { userId },
      include: {
        temple: {
          select: {
            id: true,
            slug: true,
            name: true,
            primaryDeity: true,
            templeType: true,
            heroImageUrl: true,
            city: true,
            district: true,
            state: true,
            latitude: true,
            longitude: true,
            isVerified: true,
            status: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return {
      success: true,
      favorites: favs
        .filter((f) => f.temple && f.temple.status === 'PUBLISHED')
        .map((f) => ({
          id: f.id,
          templeId: f.templeId,
          createdAt: f.createdAt,
          temple: f.temple,
        })),
    };
  }

  async addFavoriteTemple(userId: number, templeId: number) {
    if (!templeId || isNaN(templeId)) {
      throw new BadRequestException('Valid templeId is required.');
    }
    const temple = await this.prisma.temple.findUnique({ where: { id: templeId } });
    if (!temple || temple.status !== 'PUBLISHED') {
      throw new NotFoundException('Published temple not found.');
    }
    const favorite = await this.prisma.templeFavorite.upsert({
      where: { userId_templeId: { userId, templeId } },
      update: {},
      create: { userId, templeId },
    });
    return { success: true, favorite };
  }

  async removeFavoriteTemple(userId: number, templeId: number) {
    if (!templeId || isNaN(templeId)) {
      throw new BadRequestException('Valid templeId is required.');
    }
    await this.prisma.templeFavorite.deleteMany({
      where: { userId, templeId },
    });
    return { success: true, message: 'Temple removed from favorites.' };
  }
}

