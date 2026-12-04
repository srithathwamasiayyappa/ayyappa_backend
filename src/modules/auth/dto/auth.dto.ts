import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CheckPhoneDto {
  @IsString()
  @MinLength(10)
  @MaxLength(20)
  phoneNumber!: string;

  @IsOptional()
  @IsIn(['LOGIN', 'REGISTER', 'login', 'register'])
  intent?: 'LOGIN' | 'REGISTER';

  @IsOptional()
  @IsIn(['CUSTOMER', 'DHARMA_KARTHA', 'DEVOTEE'])
  role?: 'CUSTOMER' | 'DHARMA_KARTHA';

  @IsOptional()
  @IsString()
  @MaxLength(120)
  fullName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  templeName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  templeTrustName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  templeCity?: string;
}

export class SendOtpDto {
  @IsString()
  @MinLength(10)
  @MaxLength(20)
  phoneNumber!: string;

  @IsOptional()
  @IsIn(['login', 'register', 'delete_account'])
  type?: 'login' | 'register' | 'delete_account';
}

export class RegisterOtpDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  fullName!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(20)
  phoneNumber!: string;

  @IsString()
  @MinLength(6)
  @MaxLength(6)
  otp!: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  preferredLang?: string;

  @IsOptional()
  @IsIn(['CUSTOMER', 'DHARMA_KARTHA'])
  role?: 'CUSTOMER' | 'DHARMA_KARTHA';

  @IsOptional()
  @IsString()
  @MaxLength(150)
  templeName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  templeTrustName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  templeCity?: string;
}

export class LoginOtpDto {
  @IsString()
  @MinLength(10)
  @MaxLength(20)
  phoneNumber!: string;

  @IsString()
  @MinLength(6)
  @MaxLength(6)
  otp!: string;

  @IsOptional()
  @IsIn(['CUSTOMER', 'DHARMA_KARTHA'])
  role?: 'CUSTOMER' | 'DHARMA_KARTHA';
}

export class RefreshTokenDto {
  @IsString()
  @MinLength(10)
  refreshToken!: string;
}

export class SwitchRoleDto {
  @IsIn(['CUSTOMER', 'DEVOTEE', 'DHARMA_KARTHA'])
  role!: 'CUSTOMER' | 'DEVOTEE' | 'DHARMA_KARTHA';
}

export class DeleteAccountDto {
  @IsOptional()
  @IsString()
  @MaxLength(20)
  phoneNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  otp?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  fullName?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  dateOfBirth?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  gender?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  rashi?: string;

  @IsOptional()
  @IsInt()
  rashiId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  nakshatram?: string;

  @IsOptional()
  @IsInt()
  nakshatraId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  state?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  district?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  pincode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  preferredLang?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  favoriteDeity?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  profileImageUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  avatarUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;

  @IsOptional()
  @IsBoolean()
  devotionalUpdatesEnabled?: boolean;
}

export class MobileContinueDto {
  @IsString()
  @MinLength(10)
  @MaxLength(25)
  phoneNumber!: string;
}

export class LoginPasswordDto {
  @IsString()
  @MinLength(5)
  @MaxLength(150)
  identifier!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(256)
  password!: string;

  @IsOptional()
  @IsIn(['CUSTOMER', 'DHARMA_KARTHA', 'DEVOTEE'])
  role?: 'CUSTOMER' | 'DHARMA_KARTHA' | 'DEVOTEE';
}

export class LoginEmailPasswordDto {
  @IsEmail()
  @MaxLength(150)
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(256)
  password!: string;

  @IsOptional()
  @IsIn(['CUSTOMER', 'DHARMA_KARTHA', 'DEVOTEE'])
  role?: 'CUSTOMER' | 'DHARMA_KARTHA' | 'DEVOTEE';
}

export class CompleteAccountDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  fullName!: string;

  @IsOptional()
  @IsString()
  @MinLength(15)
  @MaxLength(256)
  password?: string;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  confirmPassword?: string;

  @IsOptional()
  @IsIn(['CUSTOMER', 'DHARMA_KARTHA', 'DEVOTEE'])
  desiredRole?: 'CUSTOMER' | 'DHARMA_KARTHA' | 'DEVOTEE';

  @IsOptional()
  @IsBoolean()
  acceptedTerms?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  preferredLang?: string;
}

export class CreatePasswordDto {
  @IsString()
  @MinLength(15)
  @MaxLength(256)
  password!: string;

  @IsString()
  @MinLength(15)
  @MaxLength(256)
  confirmPassword!: string;
}

export class ChangePasswordDto {
  @IsOptional()
  @IsString()
  @MaxLength(256)
  currentPassword?: string;

  @IsString()
  @MinLength(15)
  @MaxLength(256)
  newPassword!: string;

  @IsString()
  @MinLength(15)
  @MaxLength(256)
  confirmPassword!: string;
}

export class ForgotPasswordDto {
  @IsString()
  @MinLength(5)
  @MaxLength(150)
  identifier!: string;

  @IsOptional()
  @IsIn(['MOBILE', 'EMAIL'])
  channel?: 'MOBILE' | 'EMAIL';
}

export class ResetPasswordDto {
  @IsString()
  @MinLength(5)
  @MaxLength(150)
  identifier!: string;

  @IsString()
  @MinLength(4)
  @MaxLength(12)
  otp!: string;

  @IsString()
  @MinLength(15)
  @MaxLength(256)
  newPassword!: string;

  @IsString()
  @MinLength(15)
  @MaxLength(256)
  confirmPassword!: string;

  @IsOptional()
  @IsIn(['MOBILE', 'EMAIL'])
  channel?: 'MOBILE' | 'EMAIL';
}
