import {
  Controller,
  Post,
  Body,
  Get,
  Put,
  Query,
  BadRequestException,
  ConflictException,
  UnauthorizedException,
  NotFoundException,
  ServiceUnavailableException,
  Logger,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PrismaService } from '../../database/prisma.service';
import { Msg91Service } from './msg91.service';
import { KeyedOtpManager } from './keyed-otp.manager';
import { EmailOtpService } from '../../common/email/email-otp.service';
import { FirebaseAuthService } from './firebase-auth.service';
import { AuthSessionService } from './auth-session.service';
import { TokenService } from '../../common/security/token.service';
import { ACCOUNT_BLOCKED_MESSAGE } from '../../common/security/constants';
import {
  Public,
  CurrentUser,
  AuthenticatedUser,
} from '../../common/security/decorators';
import {
  CheckPhoneDto,
  SendOtpDto,
  RegisterOtpDto,
  LoginOtpDto,
  RefreshTokenDto,
  SwitchRoleDto,
  DeleteAccountDto,
  UpdateProfileDto,
  MobileContinueDto,
  LoginPasswordDto,
  LoginEmailPasswordDto,
  CompleteAccountDto,
  CreatePasswordDto,
  ForgotPasswordDto,
  ResetPasswordDto,
} from './dto/auth.dto';
import { normalizeMobileNumber, getPhoneLookupVariants } from '../../common/utils/phone.util';
import { validatePasswordPolicy, hashPassword, verifyPassword, persistUserPassword } from '../../common/security/password.util';
import * as crypto from 'crypto';

@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly firebaseAuthService: FirebaseAuthService,
    private readonly authSessionService: AuthSessionService,
    private readonly tokenService: TokenService,
  ) {}

  /**
   * Helper to ensure database is online before performing any operation
   * Logs error details and throws 503 Service Unavailable if database is unreachable.
   */
  private async ensureDatabaseOnline(): Promise<void> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch (dbErr: any) {
      this.logger.error(`Database health check failed: ${dbErr?.message || dbErr}`);
      throw new ServiceUnavailableException(
        `Database connection error: ${dbErr?.message || 'Database unavailable'}. Please verify MariaDB credentials in cPanel .env.`,
      );
    }
  }

  /**
   * Check if Phone Number is already registered in MariaDB
   * POST /api/v1/auth/check-phone
   */
  @Public()
  @Post('check-phone')
  async checkPhone(@Body() body: CheckPhoneDto) {
    await this.ensureDatabaseOnline();

    const { phoneNumber } = body;
    if (!phoneNumber || phoneNumber.trim().length < 10) {
      throw new BadRequestException('Please enter a valid 10-digit mobile number.');
    }

    const cleanPhone = phoneNumber.trim().replace(/[^0-9]/g, '').slice(-10);
    const requestedRole = (body.role || 'CUSTOMER').toUpperCase();
    const reqIntent = body.intent ? body.intent.toUpperCase() : null;

    let user = null;
    let memberships: any[] = [];
    try {
      user = await this.prisma.appUser.findFirst({
        where: {
          OR: [
            { phoneNumber: cleanPhone },
            { phoneNumber: `+91${cleanPhone}` },
            { phoneNumber: `91${cleanPhone}` },
          ],
        },
      });

      if (user) {
        try {
          memberships = await (this.prisma as any).templeMembership.findMany({
            where: { userId: user.id },
          });
        } catch {}
      }
    } catch (dbErr: any) {
      this.logger.warn(`Direct DB query failed, attempting health check: ${dbErr?.message || dbErr}`);
      await this.ensureDatabaseOnline();
    }

    // Role detection:
    // User is registered as CUSTOMER if user record exists.
    // User is registered as DHARMA_KARTHA if user record exists AND:
    // (memberships exist OR addressLine contains DK_META with role DHARMA_KARTHA).
    let hasCustomerAccount = Boolean(user);
    let hasDharmaKarthaAccount = false;

    if (user) {
      if (memberships && memberships.length > 0) {
        hasDharmaKarthaAccount = true;
      } else if (user.addressLine?.startsWith('DK_META:')) {
        try {
          const parsed = JSON.parse(user.addressLine.replace('DK_META:', ''));
          if (parsed.role === 'DHARMA_KARTHA' || parsed.templeName) {
            hasDharmaKarthaAccount = true;
          }
        } catch {}
      }
    }

    // Role-specific registration status
    const isRegisteredForRole = requestedRole === 'DHARMA_KARTHA' ? hasDharmaKarthaAccount : hasCustomerAccount;
    const isSuspended = Boolean(user?.isSuspended);

    let message = 'Mobile number verified successfully.';
    let navigationAction = isRegisteredForRole ? 'LOGIN' : 'REGISTER';

    if (isSuspended) {
      message = ACCOUNT_BLOCKED_MESSAGE;
      navigationAction = 'SUSPENDED';
    } else if (requestedRole === 'DHARMA_KARTHA') {
      if (hasDharmaKarthaAccount) {
        if (reqIntent === 'REGISTER') {
          message = 'This mobile number is already registered as a Dharma Kartha (Temple Founder). Please proceed to Login.';
        } else {
          message = 'Dharma Kartha mobile number verified. Proceeding with Login OTP.';
        }
        navigationAction = 'LOGIN';
      } else {
        // Not registered as Dharma Kartha yet!
        if (reqIntent === 'LOGIN') {
          message = hasCustomerAccount
            ? 'This mobile number is registered as a Customer, but not as a Dharma Kartha. Please register your temple founder profile first.'
            : 'No Dharma Kartha account found with this mobile number. Please register your temple founder profile first.';
        } else {
          message = 'Mobile number verified. Proceeding with Dharma Kartha registration.';
        }
        navigationAction = 'REGISTER';
      }
    } else {
      // Customer Role
      if (hasCustomerAccount) {
        if (reqIntent === 'REGISTER') {
          message = 'This mobile number is already registered as a Customer. Please proceed to Login.';
        } else {
          message = 'Customer mobile number verified. Proceeding with Login OTP.';
        }
        navigationAction = 'LOGIN';
      } else {
        if (reqIntent === 'LOGIN') {
          message = 'This mobile number is not registered as a Customer yet. Please create your devotee account first.';
        } else {
          message = 'Mobile number verified. Proceeding with Customer Registration OTP.';
        }
        navigationAction = 'REGISTER';
      }
    }

    return {
      success: true,
      isRegistered: isRegisteredForRole,
      hasCustomerAccount,
      hasDharmaKarthaAccount,
      role: requestedRole,
      templeName: body.templeName ? body.templeName.trim() : undefined,
      templeTrustName: body.templeTrustName ? body.templeTrustName.trim() : undefined,
      templeCity: body.templeCity ? body.templeCity.trim() : undefined,
      isSuspended,
      phoneNumber: cleanPhone,
      navigationAction,
      redirectTo: isRegisteredForRole ? '/auth-login' : '/auth-register',
      message,
    };
  }

  /**
   * Firebase Phone OTP Authentication
   * POST /api/v1/auth/firebase-phone
   * Strictly verifies signed Firebase Phone ID tokens against Firebase Admin SDK & Identity Toolkit.
   * - Enforces verified phone_number claim
   * - Applies LOGIN vs REGISTER intent policies
   * - Enforces account suspension checks
   * - Atomically provisions or authenticates devotee in MariaDB
   */
  @Public()
  @Post('firebase-phone')
  async firebasePhoneAuth(@Body() body: {
    idToken: string;
    intent?: 'LOGIN' | 'REGISTER';
    fullName?: string;
    preferredLang?: string;
    role?: 'CUSTOMER' | 'DHARMA_KARTHA';
    templeName?: string;
    templeTrustName?: string;
    templeCity?: string;
  }) {
    await this.ensureDatabaseOnline();

    const { idToken, intent = 'LOGIN', fullName, preferredLang, role, templeName, templeTrustName, templeCity } = body;
    return this.firebaseAuthService.authenticateWithFirebasePhone({
      idToken,
      intent,
      fullName,
      preferredLang,
      role,
      templeName,
      templeTrustName,
      templeCity,
    });
  }

  /**
   * Request 6-Digit OTP (Supports MSG91 carrier delivery or Keyed HMAC Verification)
   * - Strict 6 digits: crypto.randomInt(100000, 1000000)
   * - 5-minute expiry
   * - 30s server-enforced cooldown
   * - Max 3 attempts
   * - Zero raw OTP exposure in logs or API responses
   */
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('send-otp')
  async sendOtp(@Body() body: SendOtpDto) {
    await this.ensureDatabaseOnline();

    const { phoneNumber, type = 'register' } = body;
    if (!phoneNumber || phoneNumber.trim().length < 10) {
      throw new BadRequestException('Please enter a valid 10-digit mobile number.');
    }

    const cleanPhone = phoneNumber.trim().replace(/[^0-9]/g, '').slice(-10);

    // Enforce 30s cooldown
    const cooldownRemaining = KeyedOtpManager.getRemainingCooldown(cleanPhone);
    if (cooldownRemaining > 0) {
      throw new BadRequestException(`Please wait ${cooldownRemaining} seconds before requesting a new OTP.`);
    }

    // Verify existing user state in database
    const existingUser = await this.prisma.appUser.findFirst({
      where: {
        OR: [
          { phoneNumber: cleanPhone },
          { phoneNumber: `+91${cleanPhone}` },
          { phoneNumber: `91${cleanPhone}` },
        ],
      },
    });

    if (type === 'register' && existingUser) {
      throw new BadRequestException('This mobile number is already registered. Please go to Sign In.');
    }
    if (type === 'login' && !existingUser) {
      throw new BadRequestException('No devotee account found with this mobile number. Please register first.');
    }
    if (type === 'delete_account' && !existingUser) {
      throw new BadRequestException('No devotee account found associated with this mobile number.');
    }
    if (existingUser && existingUser.isDeleted) {
      throw new UnauthorizedException('This devotee account has been deactivated. Please contact temple administration.');
    }
    if (existingUser && existingUser.isSuspended) {
      throw new UnauthorizedException(ACCOUNT_BLOCKED_MESSAGE);
    }

    // Carrier SMS Verification Gate (MSG91 / Enterprise SMS Gateways)
    const isMsg91Active = Boolean(process.env.MSG91_AUTH_KEY);

    if (isMsg91Active) {
      // Production MSG91 SendOTP v5 API Dispatch
      const msg91Result = await Msg91Service.sendOtp(cleanPhone);
      if (!msg91Result.success) {
        throw new BadRequestException(msg91Result.message);
      }
      return {
        success: true,
        message: 'Verification code sent to your registered mobile number.',
        phoneNumber: cleanPhone,
      };
    }

    throw new ServiceUnavailableException('SMS verification gateway is not configured.');
  }

  /**
   * Permanently delete authenticated devotee account and revoke all sessions
   * POST /api/v1/auth/delete-account
   */
  @Post('delete-account')
  async deleteAccount(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: DeleteAccountDto,
  ) {
    await this.ensureDatabaseOnline();

    const user = await this.prisma.appUser.findUnique({
      where: { id: principal.id },
    });

    if (!user || user.isDeleted) {
      throw new NotFoundException('Devotee account not found.');
    }

    const { otp, reason } = body;
    const registeredPhone = user.phoneNumber
      ? user.phoneNumber.trim().replace(/[^0-9]/g, '').slice(-10)
      : null;

    if (registeredPhone) {
      if (!otp || otp.trim().length < 4) {
        throw new BadRequestException('Please enter the verification OTP sent to your registered mobile.');
      }
      const isMsg91Active = Boolean(process.env.MSG91_AUTH_KEY);
      if (isMsg91Active) {
        const msg91Verify = await Msg91Service.verifyOtp(registeredPhone, otp.trim());
        if (!msg91Verify.verified) {
          throw new BadRequestException(msg91Verify.message || 'Invalid or expired OTP code.');
        }
      } else {
        const localVerify = KeyedOtpManager.verify(registeredPhone, otp.trim());
        if (!localVerify.valid) {
          throw new BadRequestException(localVerify.reason || 'Invalid or expired OTP code.');
        }
      }
    }

    // Soft delete devotee record in database
    await this.prisma.appUser.update({
      where: { id: user.id },
      data: {
        isDeleted: true,
        deletedAt: new Date(),
        deletionRequested: true,
        deletionRequestedAt: new Date(),
        deletionReason: reason ? reason.trim().slice(0, 500) : 'Requested by authenticated devotee',
      },
    });

    // Immediately revoke all active refresh/session tokens for this user
    await this.tokenService.revokeAllUserSessions(user.id);

    // Write audit log for administrator review in admin panel
    try {
      await this.prisma.adminAuditLog.create({
        data: {
          action: 'USER_DELETION_REQUESTED',
          targetType: 'APP_USER',
          targetId: String(user.id),
          detailsJson: JSON.stringify({
            userId: user.id,
            phone: registeredPhone,
            fullName: user.fullName,
            reason: reason ? reason.trim().slice(0, 500) : 'Requested by authenticated devotee',
            requestedAt: new Date().toISOString(),
          }),
        },
      });
    } catch {}

    return {
      success: true,
      message: 'Your devotee account has been permanently deleted.',
    };
  }

  /**
   * Register with Devotee Full Name + Mobile + OTP
   * - Enforces database uniqueness
   * - Atomic OTP consumption
   * - Fails with 503 if database commit fails
   */
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('register-otp')
  async registerWithOtp(@Body() body: RegisterOtpDto) {
    await this.ensureDatabaseOnline();

    const { fullName, phoneNumber, otp, email, preferredLang, role = 'CUSTOMER', templeName, templeTrustName, templeCity } = body;

    if (!fullName || !fullName.trim()) {
      throw new BadRequestException('Please enter devotee full name.');
    }
    if (!phoneNumber || phoneNumber.trim().length < 10) {
      throw new BadRequestException('Please enter a valid 10-digit mobile number.');
    }
    if (!otp || otp.trim().length !== 6) {
      throw new BadRequestException('Please enter the 6-digit OTP code.');
    }

    const cleanPhone = phoneNumber.trim().replace(/[^0-9]/g, '').slice(-10);

    // Verify OTP through MSG91 (Production) or KeyedOtpManager
    const isMsg91Active = Boolean(process.env.MSG91_AUTH_KEY);
    if (isMsg91Active) {
      const msg91Verify = await Msg91Service.verifyOtp(cleanPhone, otp.trim());
      if (!msg91Verify.verified) {
        throw new BadRequestException(msg91Verify.message);
      }
    } else {
      const localVerify = KeyedOtpManager.verify(cleanPhone, otp.trim());
      if (!localVerify.valid) {
        throw new BadRequestException(localVerify.reason || 'Invalid or expired OTP code.');
      }
    }

    // Check duplicate account
    const existing = await this.prisma.appUser.findFirst({
      where: {
        OR: [
          { phoneNumber: cleanPhone },
          { phoneNumber: `+91${cleanPhone}` },
          { phoneNumber: `91${cleanPhone}` },
        ],
      },
    });
    if (existing) {
      throw new BadRequestException('This mobile number is already registered. Please login.');
    }

    const isDharmaKartha = (role || '').toUpperCase() === 'DHARMA_KARTHA';
    const dkMeta = isDharmaKartha
      ? {
          role: 'DHARMA_KARTHA',
          templeName: templeName || '',
          templeTrustName: templeTrustName || '',
          templeCity: templeCity || '',
          registeredAt: new Date().toISOString(),
        }
      : null;

    try {
      const newUser = await this.prisma.appUser.create({
        data: {
          phoneNumber: cleanPhone,
          fullName: fullName.trim(),
          email: email?.trim() || null,
          preferredLang: preferredLang || 'en',
          ...(dkMeta ? { addressLine: `DK_META:${JSON.stringify(dkMeta)}`, dharmaKarthaStatus: 'PENDING' } : {}),
          lastActiveAt: new Date(),
        },
      });

      if (isDharmaKartha) {
        await this.authSessionService.grantRole(newUser.id, 'DHARMA_KARTHA');
      } else {
        await this.authSessionService.grantRole(newUser.id, 'DEVOTEE');
      }
      const session = await this.authSessionService.issueSessionForUser(
        newUser,
        isDharmaKartha ? 'DHARMA_KARTHA' : 'CUSTOMER',
      );

      return {
        success: true,
        message: 'Registration has been successfully completed.',
        ...session,
        user: {
          id: newUser.id,
          phoneNumber: newUser.phoneNumber,
          fullName: newUser.fullName,
          email: newUser.email,
          preferredLang: newUser.preferredLang,
          role: session.activeRole,
          activeRole: session.activeRole,
          roles: session.roles,
          dharmaKarthaStatus: session.dharmaKarthaStatus,
          profileImageUrl: newUser.profileImageUrl || '',
          avatarUrl: newUser.profileImageUrl || '',
        },
      };
    } catch (err: any) {
      if (err.code === 'P2002') {
        throw new BadRequestException('This mobile number is already registered. Please login.');
      }
      throw err;
    }
  }

  /**
   * Login with Registered Mobile + OTP
   * - Enforces verified phone lookup
   * - Enforces suspended account rejection
   * - Issues authenticated devotee session with JWT & refresh token
   */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('login-otp')
  async loginWithOtp(@Body() body: LoginOtpDto) {
    await this.ensureDatabaseOnline();

    const { phoneNumber, otp, role = 'CUSTOMER' } = body;

    if (!phoneNumber || phoneNumber.trim().length < 10) {
      throw new BadRequestException('Please enter a valid 10-digit mobile number.');
    }
    if (!otp || otp.trim().length !== 6) {
      throw new BadRequestException('Please enter the 6-digit OTP code.');
    }

    const cleanPhone = phoneNumber.trim().replace(/[^0-9]/g, '').slice(-10);

    // Verify OTP through MSG91 (Production) or KeyedOtpManager
    const isMsg91Active = Boolean(process.env.MSG91_AUTH_KEY);
    if (isMsg91Active) {
      const msg91Verify = await Msg91Service.verifyOtp(cleanPhone, otp.trim());
      if (!msg91Verify.verified) {
        throw new BadRequestException(msg91Verify.message);
      }
    } else {
      const localVerify = KeyedOtpManager.verify(cleanPhone, otp.trim());
      if (!localVerify.valid) {
        throw new BadRequestException(localVerify.reason || 'Invalid or expired OTP code.');
      }
    }

    // Lookup user in database
    const user = await this.prisma.appUser.findFirst({
      where: {
        OR: [
          { phoneNumber: cleanPhone },
          { phoneNumber: `+91${cleanPhone}` },
          { phoneNumber: `91${cleanPhone}` },
        ],
      },
    });

    if (!user) {
      throw new UnauthorizedException('No devotee account found with this mobile number. Please register first.');
    }

    if (user.isDeleted) {
      throw new UnauthorizedException('This devotee account has been deactivated. Please contact temple administration.');
    }

    if (user.isSuspended) {
      throw new UnauthorizedException(ACCOUNT_BLOCKED_MESSAGE);
    }

    await this.authSessionService.grantRole(user.id, 'DEVOTEE');
    const session = await this.authSessionService.issueSessionForUser(user, role);

    // Update active timestamp
    await this.prisma.appUser.update({
      where: { id: user.id },
      data: { lastActiveAt: new Date() },
    });

    return {
      success: true,
      message: 'Successfully logged in.',
      ...session,
      user: {
        id: user.id,
        phoneNumber: user.phoneNumber,
        fullName: user.fullName,
        email: user.email,
        role: session.activeRole,
        activeRole: session.activeRole,
        roles: session.roles,
        dharmaKarthaStatus: session.dharmaKarthaStatus,
        preferredLang: user.preferredLang,
        profileImageUrl: user.profileImageUrl || '',
        avatarUrl: user.profileImageUrl || '',
      },
    };
  }

  /**
   * Google Identity OAuth Token Verification
   * Strictly verifies signed Google identity tokens directly against Google's tokeninfo API.
   * - Mandatory idToken verification
   * - Cryptographic signature & expiry validation via Google OAuth2 service
   * - Google Issuer verification ('accounts.google.com' or 'https://accounts.google.com')
   * - Audience verification against authorized Firebase project / Google Client IDs
   * - Verified email status check (email_verified === 'true' / true)
   * - Devotee account suspension gate
   * - Extracts verified identity directly from Google's cryptographically signed claims
   * - Prevents unauthenticated email/name injection
   */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('google')
  async googleAuth(@Body() body: {
    idToken?: string;
    email?: string;
    fullName?: string;
    googleId?: string;
    role?: 'CUSTOMER' | 'DHARMA_KARTHA';
  }) {
    await this.ensureDatabaseOnline();

    const { idToken, email: inputEmail, fullName: inputFullName, googleId: inputGoogleId } = body;

    if (!idToken || !idToken.trim()) {
      throw new BadRequestException('Google ID token is required for authentication.');
    }

    const tokenStr = idToken.trim();

    // Reject any mock, simulated, or dev tokens
    if (tokenStr.startsWith('dev_') || tokenStr.startsWith('dynamic_') || tokenStr.includes('_payload_')) {
      throw new UnauthorizedException('Simulated or mock Google credentials are not accepted.');
    }

    let tokenInfo: any;
    try {
      // Check as ID token first, fallback to userinfo if access token
      const verifyRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(tokenStr)}`);
      if (verifyRes.ok) {
        tokenInfo = await verifyRes.json();
      } else {
        const accessVerifyRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(tokenStr)}`);
        if (accessVerifyRes.ok) {
          tokenInfo = await accessVerifyRes.json();
        } else {
          throw new UnauthorizedException('Invalid or expired Google identity token.');
        }
      }
    } catch (err: any) {
      if (err instanceof UnauthorizedException) throw err;
      throw new ServiceUnavailableException('Google identity verification service unreachable. Please check network connection.');
    }

    // 1. Verify Issuer: If id_token, check issuer
    const validIssuers = ['accounts.google.com', 'https://accounts.google.com'];
    if (tokenInfo.iss && !validIssuers.includes(tokenInfo.iss)) {
      throw new UnauthorizedException('Google identity token issuer is invalid.');
    }

    // 2. Exact OAuth Audience Allowlist Verification (Fail-Closed)
    // For id_token it is 'aud', for access_token it is 'aud' or 'azp'
    const tokenAud = (tokenInfo.aud || tokenInfo.azp || '').trim();

    const allowedClientIds = [
      process.env.GOOGLE_OAUTH_CLIENT_ID,
      process.env.GOOGLE_WEB_CLIENT_ID,
      process.env.GOOGLE_ANDROID_CLIENT_ID,
      process.env.GOOGLE_IOS_CLIENT_ID,
    ].filter(Boolean) as string[];

    // Strict Fail-Closed Policy: If no authorized client IDs are configured on the server, reject authentication
    if (allowedClientIds.length === 0) {
      throw new ServiceUnavailableException(
        'Google OAuth authentication is not configured: No authorized client IDs registered in server environment.'
      );
    }

    // Exact string comparison — NO prefix matching, NO suffix matching, NO project-number fallbacks
    if (!allowedClientIds.includes(tokenAud)) {
      throw new UnauthorizedException(
        `Google identity token audience '${tokenAud}' is not recognized or authorized on this server.`
      );
    }

    // 3. Verify Email and Email Verification Status
    const verifiedEmail = tokenInfo.email;
    const verifiedGoogleId = tokenInfo.sub;
    const verifiedName = tokenInfo.name || tokenInfo.given_name || 'Google Devotee';

    if (!verifiedEmail) {
      throw new UnauthorizedException('Google identity token did not return a verified email address.');
    }

    if (tokenInfo.email_verified === 'false' || tokenInfo.email_verified === false) {
      throw new UnauthorizedException('Google account email address has not been verified by Google.');
    }

    if (!verifiedGoogleId) {
      throw new UnauthorizedException('Google identity token missing stable subject claim (sub).');
    }

    // 4. Secure Devotee Resolution: Check SocialAuthAccount first, then legacy googleId
    let user = await this.authSessionService.findUserBySocialAccount('GOOGLE', verifiedGoogleId);
    if (!user) {
      user = await this.prisma.appUser.findUnique({
        where: { googleId: verifiedGoogleId },
      });
    }

    if (user) {
      // Existing Google-linked devotee: Update login timestamp and sync name
      user = await this.prisma.appUser.update({
        where: { id: user.id },
        data: {
          lastActiveAt: new Date(),
          ...(user.fullName === 'Google Devotee' || !user.fullName ? { fullName: verifiedName } : {}),
        },
      });
    } else {
      // Check if another account exists with this verified email
      const existingAccountWithEmail = await this.prisma.appUser.findUnique({
        where: { email: verifiedEmail },
      });

      if (existingAccountWithEmail) {
        // Prevent silent merging of accounts across different credentials without active session
        throw new BadRequestException(
          'An account with this email address already exists. Please log in with your primary credential (such as Mobile OTP) to access your profile.'
        );
      }

      // Safe creation of new devotee via Google Registration
      user = await this.prisma.appUser.create({
        data: {
          email: verifiedEmail,
          fullName: verifiedName,
          googleId: verifiedGoogleId,
          preferredLang: 'en',
          lastActiveAt: new Date(),
        },
      });
    }

    // 5. Account Suspension / Deletion Gate
    if (user.isDeleted) {
      throw new UnauthorizedException('This devotee account has been deactivated. Please contact temple administration.');
    }
    if (user.isSuspended) {
      throw new UnauthorizedException(ACCOUNT_BLOCKED_MESSAGE);
    }

    if (String(body.role || '').toUpperCase() === 'DHARMA_KARTHA') {
      if (!user.dharmaKarthaStatus || user.dharmaKarthaStatus === 'NONE') {
        user = await this.prisma.appUser.update({
          where: { id: user.id },
          data: { dharmaKarthaStatus: 'PENDING' },
        });
      }
      await this.authSessionService.grantRole(user.id, 'DHARMA_KARTHA');
    } else {
      await this.authSessionService.grantRole(user.id, 'DEVOTEE');
    }
    await this.authSessionService.upsertSocialAccount(user.id, 'GOOGLE', verifiedGoogleId, verifiedEmail);
    const session = await this.authSessionService.issueSessionForUser(user, body.role);

    return {
      success: true,
      message: 'Successfully logged in with Google.',
      ...session,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        phoneNumber: user.phoneNumber,
        preferredLang: user.preferredLang,
        role: session.activeRole,
        activeRole: session.activeRole,
        roles: session.roles,
        dharmaKarthaStatus: session.dharmaKarthaStatus,
        profileImageUrl: user.profileImageUrl || '',
        avatarUrl: user.profileImageUrl || '',
        profileOnboardingStatus: user.profileOnboardingStatus || 'PENDING',
      },
    };
  }

  /**
   * Cached Apple Public Keys for cryptographic JWT signature verification
   */
  private static appleKeysCache: { keys: any[]; expiresAt: number } | null = null;

  private async getAppleSigningKey(kid: string): Promise<crypto.KeyObject | null> {
    const now = Date.now();
    if (!AuthController.appleKeysCache || now > AuthController.appleKeysCache.expiresAt) {
      try {
        const res = await fetch('https://appleid.apple.com/auth/keys');
        if (res.ok) {
          const data = await res.json();
          AuthController.appleKeysCache = {
            keys: data.keys || [],
            expiresAt: now + 24 * 60 * 60 * 1000, // cache for 24 hours
          };
        }
      } catch (err: any) {
        this.logger.warn(`Failed to fetch Apple public keys from appleid.apple.com: ${err?.message}`);
      }
    }

    const keyData = AuthController.appleKeysCache?.keys?.find((k: any) => k.kid === kid);
    if (!keyData) {
      return null;
    }

    try {
      return crypto.createPublicKey({ key: keyData, format: 'jwk' });
    } catch {
      return null;
    }
  }

  /**
   * Apple Identity Sign In / Registration Verification
   * POST /api/v1/auth/apple
   * Accepts verified Apple identity token & authorization claims.
   * - Decodes cryptographically signed JWT header & claims
   * - Cryptographically verifies signature using Apple's JWKS public keys
   * - Validates Issuer ('https://appleid.apple.com')
   * - Validates Audience against configured APPLE_CLIENT_ID / bundle ID
   * - Extracts Apple user subject identifier (sub), email, and devotee name
   * - Disallows silent account hijacking (finds by sub; requires auth to link)
   */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('apple')
  async appleAuth(@Body() body: {
    identityToken?: string;
    authorizationCode?: string;
    user?: {
      email?: string;
      name?: {
        firstName?: string;
        lastName?: string;
      };
    };
    fullName?: string;
    email?: string;
    role?: 'CUSTOMER' | 'DHARMA_KARTHA';
  }) {
    await this.ensureDatabaseOnline();

    const { identityToken, user: appleUser, fullName: directFullName, email: directEmail } = body;

    if (!identityToken || !identityToken.trim()) {
      throw new BadRequestException('Apple identity token is required.');
    }

    const tokenClean = identityToken.trim();
    const parts = tokenClean.split('.');
    if (parts.length !== 3) {
      throw new BadRequestException('Malformed Apple identity token structure.');
    }

    // Decode JWT Header & Payload
    let tokenHeader: any = null;
    let tokenPayload: any = null;
    try {
      tokenHeader = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      tokenPayload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    } catch {
      throw new BadRequestException('Failed to decode Apple identity token.');
    }

    if (!tokenHeader || !tokenPayload) {
      throw new UnauthorizedException('Invalid Apple identity token contents.');
    }

    // Cryptographic RS256 signature verification against Apple JWKS
    if (tokenHeader.alg !== 'RS256') {
      throw new UnauthorizedException(`Unsupported Apple token algorithm: ${tokenHeader.alg}`);
    }

    const signingKey = await this.getAppleSigningKey(tokenHeader.kid);
    if (!signingKey) {
      throw new UnauthorizedException('Unable to resolve Apple signing key for identity token.');
    }
    const dataToVerify = `${parts[0]}.${parts[1]}`;
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(dataToVerify);
    const isSignatureValid = verifier.verify(signingKey, Buffer.from(parts[2], 'base64url'));
    if (!isSignatureValid) {
      throw new UnauthorizedException('Apple identity token signature verification failed.');
    }

    // Verify Issuer
    if (tokenPayload.iss !== 'https://appleid.apple.com') {
      throw new UnauthorizedException(`Untrusted Apple token issuer: ${tokenPayload.iss}`);
    }

    // Verify Expiration
    const nowSec = Math.floor(Date.now() / 1000);
    if (!tokenPayload.exp || tokenPayload.exp < nowSec) {
      throw new UnauthorizedException('Apple identity token has expired.');
    }

    // Strict Fail-Closed Audience Verification against configured Apple Bundle/Service IDs
    const allowedAppleAudiences = [
      'in.saranamayyappa.app',
      process.env.APPLE_CLIENT_ID,
      process.env.APPLE_BUNDLE_ID,
      process.env.APPLE_SERVICE_ID,
    ].filter(Boolean) as string[];
    if (!tokenPayload.aud || !allowedAppleAudiences.includes(tokenPayload.aud)) {
      throw new UnauthorizedException(
        `Apple token audience '${tokenPayload.aud || ''}' is not authorized.`,
      );
    }

    const appleSubjectId = tokenPayload.sub;
    if (!appleSubjectId) {
      throw new UnauthorizedException('Apple token missing stable subject claim (sub).');
    }

    // Extract email
    const verifiedEmail = tokenPayload.email || appleUser?.email || directEmail || null;

    // Compose devotee name
    let computedName = 'Apple Devotee';
    if (appleUser?.name?.firstName || appleUser?.name?.lastName) {
      computedName = [appleUser.name.firstName, appleUser.name.lastName].filter(Boolean).join(' ');
    } else if (directFullName) {
      computedName = directFullName.trim();
    } else if (verifiedEmail) {
      computedName = verifiedEmail.split('@')[0];
    }

    // Find devotee strictly by SocialAuthAccount or stable Apple Subject ID (deviceUuid = apple:<sub_id>)
    const appleDeviceIdentifier = `apple:${appleSubjectId}`;
    let user = await this.authSessionService.findUserBySocialAccount('APPLE', appleSubjectId);
    if (!user) {
      user = await this.prisma.appUser.findFirst({
        where: { deviceUuid: appleDeviceIdentifier },
      });
    }

    if (user) {
      // Existing Apple-linked devotee
      user = await this.prisma.appUser.update({
        where: { id: user.id },
        data: {
          lastActiveAt: new Date(),
          ...(user.fullName === 'Apple Devotee' || !user.fullName ? { fullName: computedName } : {}),
        },
      });
    } else {
      // Check if an existing account has this email
      if (verifiedEmail) {
        const existingEmailUser = await this.prisma.appUser.findUnique({
          where: { email: verifiedEmail },
        });

        if (existingEmailUser) {
          throw new BadRequestException(
            'An account with this email address already exists. Please log in with your primary credential to link Apple.'
          );
        }
      }

      // Register new devotee via Apple Sign-In
      user = await this.prisma.appUser.create({
        data: {
          email: verifiedEmail,
          fullName: computedName,
          deviceUuid: appleDeviceIdentifier,
          preferredLang: 'en',
          lastActiveAt: new Date(),
        },
      });
    }

    // Suspension & Deletion gate
    if (user.isDeleted) {
      throw new UnauthorizedException('This devotee account has been deactivated. Please contact temple administration.');
    }
    if (user.isSuspended) {
      throw new UnauthorizedException(ACCOUNT_BLOCKED_MESSAGE);
    }

    if (String(body.role || '').toUpperCase() === 'DHARMA_KARTHA') {
      if (!user.dharmaKarthaStatus || user.dharmaKarthaStatus === 'NONE') {
        user = await this.prisma.appUser.update({
          where: { id: user.id },
          data: { dharmaKarthaStatus: 'PENDING' },
        });
      }
      await this.authSessionService.grantRole(user.id, 'DHARMA_KARTHA');
    } else {
      await this.authSessionService.grantRole(user.id, 'DEVOTEE');
    }
    await this.authSessionService.upsertSocialAccount(user.id, 'APPLE', appleSubjectId, verifiedEmail);
    const session = await this.authSessionService.issueSessionForUser(user, body.role);

    return {
      success: true,
      message: 'Successfully authenticated with Apple.',
      ...session,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        phoneNumber: user.phoneNumber,
        preferredLang: user.preferredLang,
        role: session.activeRole,
        activeRole: session.activeRole,
        roles: session.roles,
        dharmaKarthaStatus: session.dharmaKarthaStatus,
        profileImageUrl: user.profileImageUrl || '',
        avatarUrl: user.profileImageUrl || '',
        profileOnboardingStatus: user.profileOnboardingStatus || 'PENDING',
      },
    };
  }

  /**
   * Rotate user refresh token (single-use rotation with replay detection)
   * POST /api/v1/auth/refresh
   */
  @Public()
  @Post('refresh')
  async refresh(@Body() body: RefreshTokenDto) {
    await this.ensureDatabaseOnline();
    const session = await this.authSessionService.refreshUserSession(body?.refreshToken);
    return {
      success: true,
      ...session,
    };
  }

  /**
   * Logout current user session
   * POST /api/v1/auth/logout
   */
  @Post('logout')
  async logout(@CurrentUser() principal: AuthenticatedUser) {
    await this.authSessionService.logoutSession(principal.sid);
    return { success: true, message: 'Logged out successfully.' };
  }

  /**
   * Logout all sessions for current user
   * POST /api/v1/auth/logout-all
   */
  @Post('logout-all')
  async logoutAll(@CurrentUser() principal: AuthenticatedUser) {
    await this.authSessionService.logoutAllSessions(principal.id);
    return { success: true, message: 'All sessions revoked.' };
  }

  /**
   * Switch active role for authenticated user (e.g. CUSTOMER <-> DHARMA_KARTHA)
   * POST /api/v1/auth/switch-role
   */
  @Post('switch-role')
  async switchRole(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: SwitchRoleDto,
  ) {
    await this.ensureDatabaseOnline();
    const session = await this.authSessionService.switchActiveRole(
      principal.id,
      principal.sid,
      body?.role,
    );
    return {
      success: true,
      ...session,
    };
  }

  /**
   * GET /api/v1/auth/profile
   * Dynamically fetch authenticated user's profile from database by ID or Phone
   * Strictly respects requested role (CUSTOMER vs DHARMA_KARTHA)
   */
  @Get('profile')
  async getProfile(
    @CurrentUser() principal: AuthenticatedUser,
    @Query('role') roleParam?: string,
  ) {
    await this.ensureDatabaseOnline();

    const user = await this.prisma.appUser.findUnique({
      where: { id: principal.id },
      include: {
        rashi: {
          include: {
            translations: true,
          },
        },
        nakshatra: {
          include: {
            translations: true,
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('Devotee profile not found in database.');
    }

    // Resolve human-readable Rashi name with fallback
    let rashiName = '';
    if (user.rashi) {
      const preferredTranslation = user.rashi.translations?.find(
        (t: any) => t.languageId === 1 || t.name,
      );
      rashiName = preferredTranslation?.name || user.rashi.code || '';
      // Strip Telugu or script suffix if needed or return clean name
      if (rashiName.includes('(')) {
        const match = rashiName.match(/\((.*?)\)/);
        if (match) rashiName = match[1];
      }
    }

    // Resolve human-readable Nakshatram name with fallback
    let nakshatraName = '';
    if (user.nakshatra) {
      const preferredTranslation = user.nakshatra.translations?.find(
        (t: any) => t.languageId === 1 || t.name,
      );
      nakshatraName = preferredTranslation?.name || user.nakshatra.code || '';
      if (nakshatraName.includes('(')) {
        const match = nakshatraName.match(/\((.*?)\)/);
        if (match) nakshatraName = match[1];
      }
    }

    // Parse dynamic role and metadata if stored in addressLine
    let userRole = 'CUSTOMER';
    let parsedTempleName = '';
    let parsedTempleTrust = user.district || '';
    let parsedTempleCity = user.city || '';
    let parsedTempleState = user.state || '';
    let userDisplayAddress = user.addressLine || '';
    let parsedFavoriteDeity = 'Lord Ayyappa';
    let hasDkAccount = false;

    if (user.addressLine?.startsWith('DK_META:') || user.addressLine?.startsWith('USER_META:')) {
      try {
        const jsonStr = user.addressLine.startsWith('DK_META:')
          ? user.addressLine.replace('DK_META:', '')
          : user.addressLine.replace('USER_META:', '');
        const parsed = JSON.parse(jsonStr);
        if (parsed.role === 'DHARMA_KARTHA' || parsed.templeName) hasDkAccount = true;
        userRole = parsed.role || (user.addressLine.startsWith('DK_META:') ? 'DHARMA_KARTHA' : 'CUSTOMER');
        parsedTempleName = parsed.templeName || '';
        parsedTempleTrust = parsed.templeTrustName || parsedTempleTrust;
        parsedTempleCity = parsed.templeCity || parsedTempleCity;
        parsedTempleState = parsed.templeState || parsedTempleState;
        userDisplayAddress = parsed.rawAddress || '';
        if (parsed.favoriteDeity) parsedFavoriteDeity = parsed.favoriteDeity;
      } catch {}
    }

    // Strictly enforce role requested by caller (CUSTOMER vs DHARMA_KARTHA)
    if (roleParam) {
      const cleanRole = roleParam.trim().toUpperCase();
      if (cleanRole === 'CUSTOMER' || cleanRole === 'DEVOTEE') {
        userRole = 'CUSTOMER';
      } else if (cleanRole === 'DHARMA_KARTHA') {
        userRole = 'DHARMA_KARTHA';
      }
    }

    return {
      success: true,
      hasCustomerAccount: true,
      hasDkAccount,
      user: {
        id: user.id,
        role: userRole,
        hasDkAccount,
        templeName: parsedTempleName,
        templeTrustName: parsedTempleTrust,
        templeCity: parsedTempleCity,
        templeState: parsedTempleState,
        fullName: user.fullName || '',
        phoneNumber: user.phoneNumber || '',
        email: user.email || '',
        dateOfBirth: user.dateOfBirth ? user.dateOfBirth.toISOString().split('T')[0] : null,
        gender: user.gender || '',
        rashi: rashiName,
        rashiId: user.rashiId,
        nakshatram: nakshatraName,
        nakshatra: nakshatraName,
        nakshatraId: user.nakshatraId,
        city: user.city || '',
        district: user.district || '',
        state: user.state || '',
        pincode: user.pincode || '',
        addressLine: userDisplayAddress,
        preferredLang: user.preferredLang || 'te',
        favoriteDeity: parsedFavoriteDeity,
        profileImageUrl: user.profileImageUrl || '',
        avatarUrl: user.profileImageUrl || '',
        profileOnboardingStatus: user.profileOnboardingStatus,
        createdAt: user.createdAt,
      },
    };
  }

  /**
   * PUT /api/v1/auth/profile
   * Dynamically update authenticated user's profile directly in database
   */
  @Put('profile')
  async updateProfile(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: UpdateProfileDto,
  ) {
    await this.ensureDatabaseOnline();

    const { fullName, email, dateOfBirth, gender, rashi, rashiId, nakshatram, nakshatraId, city, state, district, pincode, preferredLang, favoriteDeity, profileImageUrl, avatarUrl, address, devotionalUpdatesEnabled } = body;

    const existingUser = await this.prisma.appUser.findUnique({
      where: { id: principal.id },
    });

    if (!existingUser) {
      throw new NotFoundException('Devotee not found in database.');
    }

    // Resolve Rashi ID
    let resolvedRashiId = rashiId || existingUser.rashiId;
    if (!rashiId && rashi && typeof rashi === 'string' && rashi.trim()) {
      const rashiClean = rashi.trim().toUpperCase();
      const foundRashi = await this.prisma.rashi.findFirst({
        where: {
          OR: [
            { code: { contains: rashiClean } },
            { translations: { some: { name: { contains: rashi.trim() } } } },
          ],
        },
      });
      if (foundRashi) resolvedRashiId = foundRashi.id;
    }

    // Resolve Nakshatra ID
    let resolvedNakshatraId = nakshatraId || existingUser.nakshatraId;
    if (!nakshatraId && nakshatram && typeof nakshatram === 'string' && nakshatram.trim()) {
      const nakshatraClean = nakshatram.trim().toUpperCase();
      const foundNakshatra = await this.prisma.nakshatra.findFirst({
        where: {
          OR: [
            { code: { contains: nakshatraClean } },
            { translations: { some: { name: { contains: nakshatram.trim() } } } },
          ],
        },
      });
      if (foundNakshatra) resolvedNakshatraId = foundNakshatra.id;
    }

    const { role, templeName, templeTrustName, templeCity, templeState } = body as any;
    let newAddressLine = address ? address.trim() : existingUser.addressLine;
    let newDistrict = district ? district.trim() : existingUser.district;
    let newState = state ? state.trim() : existingUser.state;

    // Pack Dharma Kartha or Customer dynamic metadata (including favoriteDeity) into addressLine
    if (role === 'DHARMA_KARTHA' || templeName || templeTrustName) {
      const dkMetadata = {
        role: role || 'DHARMA_KARTHA',
        templeName: templeName || '',
        templeTrustName: templeTrustName || '',
        templeCity: templeCity || city || '',
        templeState: templeState || state || '',
        favoriteDeity: favoriteDeity || 'Lord Ayyappa',
        rawAddress: address ? address.trim() : (existingUser.addressLine?.startsWith('DK_META:') ? '' : existingUser.addressLine),
      };
      newAddressLine = `DK_META:${JSON.stringify(dkMetadata)}`;
      if (templeTrustName) newDistrict = templeTrustName.slice(0, 100);
      if (templeState || state) newState = (templeState || state).slice(0, 100);
    } else if (favoriteDeity || (role === 'CUSTOMER' && existingUser.addressLine?.startsWith('USER_META:'))) {
      let existingCustomMeta: any = {};
      if (existingUser.addressLine?.startsWith('USER_META:')) {
        try {
          existingCustomMeta = JSON.parse(existingUser.addressLine.replace('USER_META:', ''));
        } catch {}
      }
      const userMeta = {
        ...existingCustomMeta,
        role: 'CUSTOMER',
        favoriteDeity: favoriteDeity || existingCustomMeta.favoriteDeity || 'Lord Ayyappa',
        rawAddress: address !== undefined ? address.trim() : (existingCustomMeta.rawAddress || existingUser.addressLine || ''),
      };
      newAddressLine = `USER_META:${JSON.stringify(userMeta)}`;
    } else if (role === 'CUSTOMER' && address) {
      newAddressLine = address.trim();
    }

    const newProfileImage = (profileImageUrl || avatarUrl)?.trim();

    const updatedUser = await this.prisma.appUser.update({
      where: { id: existingUser.id },
      data: {
        ...(fullName ? { fullName: fullName.trim() } : {}),
        ...(email ? { email: email.trim() } : {}),
        ...(dateOfBirth ? { dateOfBirth: new Date(dateOfBirth) } : {}),
        ...(gender ? { gender } : {}),
        ...(resolvedRashiId ? { rashiId: resolvedRashiId } : {}),
        ...(resolvedNakshatraId ? { nakshatraId: resolvedNakshatraId } : {}),
        ...(city ? { city: city.trim() } : {}),
        ...(pincode ? { pincode: pincode.trim().replace(/[^0-9]/g, '').slice(0, 10) } : {}),
        ...(preferredLang ? { preferredLang: preferredLang.trim().slice(0, 10) } : {}),
        ...(newProfileImage ? { profileImageUrl: newProfileImage } : {}),
        ...(newAddressLine ? { addressLine: newAddressLine } : {}),
        ...(newDistrict ? { district: newDistrict } : {}),
        ...(newState ? { state: newState } : {}),
        ...(devotionalUpdatesEnabled !== undefined ? { devotionalUpdatesEnabled: Boolean(devotionalUpdatesEnabled) } : {}),
        profileOnboardingStatus: 'COMPLETED',
        profileCompletedAt: new Date(),
      },
      include: {
        rashi: { include: { translations: true } },
        nakshatra: { include: { translations: true } },
      },
    });

    let returnRashiName = rashi || '';
    if (updatedUser.rashi) {
      const t = updatedUser.rashi.translations?.find((tr: any) => tr.languageId === 1 || tr.name);
      returnRashiName = t?.name || updatedUser.rashi.code;
      if (returnRashiName.includes('(')) {
        const m = returnRashiName.match(/\((.*?)\)/);
        if (m) returnRashiName = m[1];
      }
    }

    let returnNakshatraName = nakshatram || '';
    if (updatedUser.nakshatra) {
      const t = updatedUser.nakshatra.translations?.find((tr: any) => tr.languageId === 1 || tr.name);
      returnNakshatraName = t?.name || updatedUser.nakshatra.code;
      if (returnNakshatraName.includes('(')) {
        const m = returnNakshatraName.match(/\((.*?)\)/);
        if (m) returnNakshatraName = m[1];
      }
    }

    // Parse dynamic role and metadata from updated user
    let userRole = 'CUSTOMER';
    let parsedTempleName = '';
    let parsedTempleTrust = updatedUser.district || '';
    let parsedTempleCity = updatedUser.city || '';
    let parsedTempleState = updatedUser.state || '';
    let userDisplayAddress = updatedUser.addressLine || '';
    let returnFavoriteDeity = favoriteDeity || 'Lord Ayyappa';

    if (updatedUser.addressLine?.startsWith('DK_META:') || updatedUser.addressLine?.startsWith('USER_META:')) {
      try {
        const jsonStr = updatedUser.addressLine.startsWith('DK_META:')
          ? updatedUser.addressLine.replace('DK_META:', '')
          : updatedUser.addressLine.replace('USER_META:', '');
        const parsed = JSON.parse(jsonStr);
        userRole = parsed.role || (updatedUser.addressLine.startsWith('DK_META:') ? 'DHARMA_KARTHA' : 'CUSTOMER');
        parsedTempleName = parsed.templeName || '';
        parsedTempleTrust = parsed.templeTrustName || parsedTempleTrust;
        parsedTempleCity = parsed.templeCity || parsedTempleCity;
        parsedTempleState = parsed.templeState || parsedTempleState;
        userDisplayAddress = parsed.rawAddress || '';
        if (parsed.favoriteDeity) returnFavoriteDeity = parsed.favoriteDeity;
      } catch {}
    }

    return {
      success: true,
      message: 'Profile updated successfully.',
      user: {
        id: updatedUser.id,
        role: userRole,
        templeName: parsedTempleName,
        templeTrustName: parsedTempleTrust,
        templeCity: parsedTempleCity,
        templeState: parsedTempleState,
        fullName: updatedUser.fullName,
        phoneNumber: updatedUser.phoneNumber,
        email: updatedUser.email,
        dateOfBirth: updatedUser.dateOfBirth ? updatedUser.dateOfBirth.toISOString().split('T')[0] : null,
        gender: updatedUser.gender,
        rashi: returnRashiName,
        rashiId: updatedUser.rashiId,
        nakshatram: returnNakshatraName,
        nakshatra: returnNakshatraName,
        nakshatraId: updatedUser.nakshatraId,
        city: updatedUser.city,
        district: updatedUser.district || '',
        state: updatedUser.state || '',
        pincode: updatedUser.pincode || '',
        preferredLang: updatedUser.preferredLang || 'te',
        favoriteDeity: returnFavoriteDeity,
        profileImageUrl: updatedUser.profileImageUrl || '',
        avatarUrl: updatedUser.profileImageUrl || '',
        addressLine: userDisplayAddress,
        profileOnboardingStatus: updatedUser.profileOnboardingStatus,
      },
    };
  }

  /**
   * Non-enumerating Mobile Number Continuation
   * POST /api/v1/auth/mobile/continue
   * Validates & normalizes the mobile number without disclosing whether it is registered or has a password.
   */
  @Public()
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @Post('mobile/continue')
  async mobileContinue(@Body() body: MobileContinueDto) {
    await this.ensureDatabaseOnline();
    const normalized = normalizeMobileNumber(body.phoneNumber);
    return {
      success: true,
      normalizedPhone: normalized.canonicalE164,
      nextStep: 'AUTH_METHODS',
      methods: ['PASSWORD', 'OTP'],
      message: 'Continue with your password or request a verification OTP.',
    };
  }

  /**
   * Unified Password Login (Mobile Number or Verified Email + Password)
   * POST /api/v1/auth/login-password
   */
  @Public()
  @Throttle({ default: { limit: 8, ttl: 60000 } })
  @Post('login-password')
  async loginWithPassword(@Body() body: LoginPasswordDto) {
    await this.ensureDatabaseOnline();
    await (this.prisma as any).ensureAppUserVerificationColumns?.();
    const rawIdentifier = String(body.identifier || '').trim();
    const isEmail = rawIdentifier.includes('@');

    let user: any = null;
    if (isEmail) {
      const cleanEmail = rawIdentifier.toLowerCase();
      user = await this.prisma.appUser.findUnique({
        where: { email: cleanEmail },
      });
      if (!user) {
        throw new UnauthorizedException('Invalid credentials or email is not verified.');
      }
      let isEmailVerified = Boolean((user as any).emailVerified);
      if (!isEmailVerified) {
        try {
          const rows: any[] = await this.prisma.$queryRawUnsafe(
            'SELECT email_verified FROM app_users WHERE id = ? LIMIT 1',
            user.id,
          );
          isEmailVerified = Number(rows?.[0]?.email_verified) === 1;
        } catch {
          // Ignore if column lookup fails
        }
      }
      if (!isEmailVerified) {
        throw new UnauthorizedException('Invalid credentials or email is not verified.');
      }
    } else {
      const variants = getPhoneLookupVariants(rawIdentifier);
      user = await this.prisma.appUser.findFirst({
        where: {
          phoneNumber: { in: variants },
        },
      });
    }

    if (!user || user.isDeleted) {
      throw new UnauthorizedException('Invalid credentials.');
    }
    if (user.isSuspended) {
      throw new UnauthorizedException(ACCOUNT_BLOCKED_MESSAGE);
    }
    if (!user.passwordHash) {
      throw new UnauthorizedException('Invalid credentials. If you have not set a password yet, please continue with OTP.');
    }

    const passwordOk = await verifyPassword(body.password, user.passwordHash);
    if (!passwordOk) {
      throw new UnauthorizedException('Invalid credentials.');
    }

    const session = await this.authSessionService.issueSessionForUser(
      { id: user.id },
      body.role,
    );
    const accountCompletion = await this.authSessionService.getAccountCompletionStatus(
      user.id,
      session.activeRole,
    );

    return {
      success: true,
      ...session,
      user: {
        id: user.id,
        fullName: user.fullName || '',
        phoneNumber: user.phoneNumber,
        email: user.email,
        preferredLang: user.preferredLang || 'te',
        role: session.activeRole,
        activeRole: session.activeRole,
        roles: session.roles,
        profileImageUrl: user.profileImageUrl || '',
        avatarUrl: user.profileImageUrl || '',
        profileOnboardingStatus: user.profileOnboardingStatus,
      },
      accountCompletion,
    };
  }

  /**
   * Verified Email + Password Login
   * POST /api/v1/auth/login-email-password
   */
  @Public()
  @Throttle({ default: { limit: 8, ttl: 60000 } })
  @Post('login-email-password')
  async loginWithEmailPassword(@Body() body: LoginEmailPasswordDto) {
    return this.loginWithPassword({
      identifier: body.email,
      password: body.password,
      role: body.role,
    });
  }

  /**
   * Authoritative Account Completion Status (Authenticated Owner Only)
   * GET /api/v1/auth/account-status
   */
  @Get('account-status')
  async getAccountStatus(@CurrentUser() principal: AuthenticatedUser) {
    await this.ensureDatabaseOnline();
    const accountCompletion = await this.authSessionService.getAccountCompletionStatus(
      principal.id,
      (principal as any).activeRole || (principal as any).role,
    );
    return {
      success: true,
      accountCompletion,
    };
  }

  /**
   * Complete Your Account Setup (Authenticated User)
   * POST /api/v1/auth/complete-account
   */
  @Post('complete-account')
  async completeAccount(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: CompleteAccountDto,
  ) {
    await this.ensureDatabaseOnline();
    const user = await this.prisma.appUser.findUnique({
      where: { id: principal.id },
    });
    if (!user || user.isDeleted) {
      throw new NotFoundException('Devotee account not found.');
    }

    const updateData: any = {
      fullName: body.fullName.trim(),
      profileOnboardingStatus: 'COMPLETED',
      profileCompletedAt: user.profileCompletedAt || new Date(),
    };
    if (body.preferredLang) {
      updateData.preferredLang = body.preferredLang.trim();
    }

    if (body.password) {
      validatePasswordPolicy(body.password, body.confirmPassword);
      const { hash, algo } = await hashPassword(body.password);
      updateData.passwordHash = hash;
      updateData.passwordAlgo = algo;
      updateData.passwordUpdatedAt = new Date();
    }

    if (body.desiredRole === 'DHARMA_KARTHA' && user.dharmaKarthaStatus === 'NONE') {
      updateData.dharmaKarthaStatus = 'PENDING_ONBOARDING';
    }

    await this.prisma.appUser.update({
      where: { id: principal.id },
      data: updateData,
    });

    const accountCompletion = await this.authSessionService.getAccountCompletionStatus(
      principal.id,
      (principal as any).activeRole || (principal as any).role,
    );

    return {
      success: true,
      message: 'Account setup completed successfully.',
      accountCompletion,
    };
  }

  /**
   * Create Password for Authenticated User without Password
   * POST /api/v1/auth/create-password
   */
  @Post('create-password')
  async createPassword(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: CreatePasswordDto,
  ) {
    await this.ensureDatabaseOnline();
    validatePasswordPolicy(body.password, body.confirmPassword);

    const user = await this.prisma.appUser.findUnique({
      where: { id: principal.id },
    });
    if (!user || user.isDeleted) {
      throw new NotFoundException('Devotee account not found.');
    }
    if (user.passwordHash) {
      throw new BadRequestException('A password is already configured. Please use Change Password.');
    }

    await this.authSessionService.assertRecentAuthentication(
      principal.id,
      (principal as any).sessionId,
    );

    const { hash, algo } = await hashPassword(body.password);
    await persistUserPassword(this.prisma, principal.id, hash, algo);

    const accountCompletion = await this.authSessionService.getAccountCompletionStatus(
      principal.id,
      (principal as any).activeRole || (principal as any).role,
    );

    return {
      success: true,
      message: 'Password created successfully.',
      accountCompletion,
    };
  }

  /**
   * Initiate Forgot Password Recovery (Non-enumerating, purpose-bound)
   * POST /api/v1/auth/forgot-password
   */
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('forgot-password')
  async forgotPassword(@Body() body: ForgotPasswordDto) {
    await this.ensureDatabaseOnline();
    const rawIdentifier = String(body.identifier || '').trim();
    const isEmail = body.channel === 'EMAIL' || rawIdentifier.includes('@');
    const genericResponse = {
      success: true,
      message: 'If an eligible verified account exists, a password recovery code has been sent.',
    };

    if (isEmail) {
      const cleanEmail = rawIdentifier.toLowerCase();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return genericResponse;
      }
      const user = await this.prisma.appUser.findFirst({
        where: { email: cleanEmail, isDeleted: false },
      });
      if (!user || user.isSuspended || !(user as any).emailVerified) {
        return genericResponse;
      }

      const key = `recovery:email:${cleanEmail}`;
      if (KeyedOtpManager.getRemainingCooldown(key) > 0) {
        return genericResponse;
      }
      const otp = String(crypto.randomInt(100000, 999999));
      KeyedOtpManager.saveChallenge(key, otp);
      try {
        await EmailOtpService.sendPasswordRecoveryOtpEmail(cleanEmail, otp, user.fullName || 'Devotee');
      } catch {
        // Never leak delivery errors or account existence on public recovery initiation
      }
      return genericResponse;
    }

    let normalized;
    try {
      normalized = normalizeMobileNumber(rawIdentifier);
    } catch {
      return genericResponse;
    }

    const user = await this.prisma.appUser.findFirst({
      where: {
        phoneNumber: { in: normalized.variants },
        isDeleted: false,
      },
    });
    if (!user || user.isSuspended || !(user as any).mobileVerified) {
      return genericResponse;
    }

    const key = `recovery:mobile:${normalized.canonicalE164}`;
    if (KeyedOtpManager.getRemainingCooldown(key) > 0) {
      return genericResponse;
    }
    if (process.env.MSG91_AUTH_KEY) {
      try {
        await Msg91Service.sendOtp(normalized.national10);
      } catch {
        // Do not leak account existence
      }
    } else {
      const otp = String(crypto.randomInt(100000, 999999));
      KeyedOtpManager.saveChallenge(key, otp);
    }
    return genericResponse;
  }

  /**
   * Complete Password Reset using Recovery-Purpose OTP
   * POST /api/v1/auth/reset-password
   */
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('reset-password')
  async resetPassword(@Body() body: ResetPasswordDto) {
    await this.ensureDatabaseOnline();
    validatePasswordPolicy(body.newPassword, body.confirmPassword);

    const rawIdentifier = String(body.identifier || '').trim();
    const isEmail = body.channel === 'EMAIL' || rawIdentifier.includes('@');

    let user: any = null;
    let recoveryKey = '';

    if (isEmail) {
      const cleanEmail = rawIdentifier.toLowerCase();
      recoveryKey = `recovery:email:${cleanEmail}`;
      const check = KeyedOtpManager.verify(recoveryKey, body.otp);
      if (!check.valid) {
        throw new BadRequestException(check.reason || 'Invalid or expired recovery verification code.');
      }
      user = await this.prisma.appUser.findFirst({
        where: { email: cleanEmail, isDeleted: false },
      });
      if (!user || !(user as any).emailVerified) {
        throw new BadRequestException('Invalid or expired recovery verification code.');
      }
    } else {
      const normalized = normalizeMobileNumber(rawIdentifier);
      recoveryKey = `recovery:mobile:${normalized.canonicalE164}`;
      if (process.env.MSG91_AUTH_KEY) {
        const msg91Verify = await Msg91Service.verifyOtp(normalized.national10, body.otp);
        if (!msg91Verify.verified) {
          throw new BadRequestException(msg91Verify.message || 'Invalid or expired recovery verification code.');
        }
      } else {
        const check = KeyedOtpManager.verify(recoveryKey, body.otp);
        if (!check.valid) {
          throw new BadRequestException(check.reason || 'Invalid or expired recovery verification code.');
        }
      }
      user = await this.prisma.appUser.findFirst({
        where: { phoneNumber: { in: normalized.variants }, isDeleted: false },
      });
      if (!user || !(user as any).mobileVerified) {
        throw new BadRequestException('Invalid or expired recovery verification code.');
      }
    }

    if (user.isSuspended) {
      throw new UnauthorizedException(ACCOUNT_BLOCKED_MESSAGE);
    }

    const { hash, algo } = await hashPassword(body.newPassword);
    await persistUserPassword(this.prisma, user.id, hash, algo);

    if (this.prisma.userSession?.updateMany) {
      try {
        await this.prisma.userSession.updateMany({
          where: { userId: user.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      } catch {
        // Ignore session revocation failure if table/column differs
      }
    }

    return {
      success: true,
      message: 'Password reset successfully. Please sign in with your new password.',
    };
  }

  /**
   * Securely Link Google Identity to Authenticated Account
   * POST /api/v1/auth/link-google
   */
  @Post('link-google')
  async linkGoogleAccount(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: { idToken?: string },
  ) {
    await this.ensureDatabaseOnline();
    await this.authSessionService.assertRecentAuthentication(
      principal.id,
      (principal as any).sessionId,
    );

    const tokenStr = String(body?.idToken || '').trim();
    if (!tokenStr) {
      throw new BadRequestException('Google ID token is required.');
    }
    if (tokenStr.startsWith('dev_') || tokenStr.startsWith('dynamic_') || tokenStr.includes('_payload_')) {
      throw new UnauthorizedException('Simulated or mock Google credentials are not accepted.');
    }

    let tokenInfo: any;
    try {
      const verifyRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(tokenStr)}`);
      if (!verifyRes.ok) {
        throw new UnauthorizedException('Invalid or expired Google identity token.');
      }
      tokenInfo = await verifyRes.json();
    } catch (err: any) {
      if (err instanceof UnauthorizedException) throw err;
      throw new ServiceUnavailableException('Google identity verification service unreachable.');
    }

    const validIssuers = ['accounts.google.com', 'https://accounts.google.com'];
    if (tokenInfo.iss && !validIssuers.includes(tokenInfo.iss)) {
      throw new UnauthorizedException('Google identity token issuer is invalid.');
    }

    const allowedClientIds = [
      process.env.GOOGLE_OAUTH_CLIENT_ID,
      process.env.GOOGLE_WEB_CLIENT_ID,
      process.env.GOOGLE_ANDROID_CLIENT_ID,
      process.env.GOOGLE_IOS_CLIENT_ID,
    ].filter(Boolean) as string[];
    if (allowedClientIds.length === 0) {
      throw new ServiceUnavailableException('Google OAuth authentication is not configured.');
    }
    const tokenAud = (tokenInfo.aud || tokenInfo.azp || '').trim();
    if (!allowedClientIds.includes(tokenAud)) {
      throw new UnauthorizedException('Google identity token audience is not authorized.');
    }
    if (tokenInfo.email_verified === 'false' || tokenInfo.email_verified === false || !tokenInfo.sub) {
      throw new UnauthorizedException('Google identity token is not verified.');
    }

    const existingOwner = await this.prisma.appUser.findFirst({
      where: {
        googleId: tokenInfo.sub,
        id: { not: principal.id },
      },
      select: { id: true },
    });
    if (existingOwner) {
      throw new ConflictException('This Google account is already linked to another user.');
    }
    const existingSocial = await this.authSessionService.findUserBySocialAccount('GOOGLE', tokenInfo.sub);
    if (existingSocial && existingSocial.id !== principal.id) {
      throw new ConflictException('This Google account is already linked to another user.');
    }

    await this.prisma.appUser.update({
      where: { id: principal.id },
      data: { googleId: tokenInfo.sub },
    });
    await this.authSessionService.upsertSocialAccount(
      principal.id,
      'GOOGLE',
      tokenInfo.sub,
      tokenInfo.email || null,
    );

    const accountCompletion = await this.authSessionService.getAccountCompletionStatus(
      principal.id,
      (principal as any).activeRole || (principal as any).role,
    );

    return {
      success: true,
      message: 'Google account linked successfully.',
      accountCompletion,
    };
  }

  /**
   * Securely Link Apple Identity to Authenticated Account
   * POST /api/v1/auth/link-apple
   */
  @Post('link-apple')
  async linkAppleAccount(
    @CurrentUser() principal: AuthenticatedUser,
    @Body() body: { identityToken?: string },
  ) {
    await this.ensureDatabaseOnline();
    await this.authSessionService.assertRecentAuthentication(
      principal.id,
      (principal as any).sessionId,
    );

    const tokenClean = String(body?.identityToken || '').trim();
    const parts = tokenClean.split('.');
    if (!tokenClean || parts.length !== 3) {
      throw new BadRequestException('Valid Apple identity token is required.');
    }

    let tokenHeader: any;
    let tokenPayload: any;
    try {
      tokenHeader = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      tokenPayload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    } catch {
      throw new BadRequestException('Failed to decode Apple identity token.');
    }

    if (tokenHeader?.alg !== 'RS256') {
      throw new UnauthorizedException('Unsupported Apple token algorithm.');
    }
    const signingKey = await this.getAppleSigningKey(tokenHeader.kid);
    if (!signingKey) {
      throw new UnauthorizedException('Unable to resolve Apple signing key.');
    }
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    if (!verifier.verify(signingKey, Buffer.from(parts[2], 'base64url'))) {
      throw new UnauthorizedException('Apple identity token signature verification failed.');
    }
    if (tokenPayload?.iss !== 'https://appleid.apple.com') {
      throw new UnauthorizedException('Untrusted Apple token issuer.');
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (!tokenPayload?.exp || tokenPayload.exp < nowSec) {
      throw new UnauthorizedException('Apple identity token has expired.');
    }
    const allowedAppleAudiences = [
      'in.saranamayyappa.app',
      process.env.APPLE_CLIENT_ID,
      process.env.APPLE_BUNDLE_ID,
      process.env.APPLE_SERVICE_ID,
    ].filter(Boolean) as string[];
    if (!tokenPayload?.aud || !allowedAppleAudiences.includes(tokenPayload.aud)) {
      throw new UnauthorizedException('Apple token audience is not authorized.');
    }
    if (!tokenPayload?.sub) {
      throw new UnauthorizedException('Apple token missing subject claim.');
    }

    const existingOwner = await this.prisma.appUser.findFirst({
      where: {
        appleId: tokenPayload.sub,
        id: { not: principal.id },
      } as any,
      select: { id: true },
    });
    if (existingOwner) {
      throw new ConflictException('This Apple account is already linked to another user.');
    }
    const existingSocial = await this.authSessionService.findUserBySocialAccount('APPLE', tokenPayload.sub);
    if (existingSocial && existingSocial.id !== principal.id) {
      throw new ConflictException('This Apple account is already linked to another user.');
    }

    await this.prisma.appUser.update({
      where: { id: principal.id },
      data: { appleId: tokenPayload.sub } as any,
    });
    await this.authSessionService.upsertSocialAccount(
      principal.id,
      'APPLE',
      tokenPayload.sub,
      tokenPayload.email || null,
    );

    const accountCompletion = await this.authSessionService.getAccountCompletionStatus(
      principal.id,
      (principal as any).activeRole || (principal as any).role,
    );

    return {
      success: true,
      message: 'Apple account linked successfully.',
      accountCompletion,
    };
  }
}
