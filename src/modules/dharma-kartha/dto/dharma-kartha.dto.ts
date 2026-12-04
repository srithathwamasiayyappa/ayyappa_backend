import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateAnnouncementDto {
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  title!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(4000)
  content!: string;

  @IsOptional()
  @IsIn(['NORMAL', 'IMPORTANT', 'URGENT'])
  priority?: 'NORMAL' | 'IMPORTANT' | 'URGENT';

  @IsOptional()
  @IsBoolean()
  isPinned?: boolean;

  @IsOptional()
  @IsString()
  startsAt?: string;

  @IsOptional()
  @IsString()
  endsAt?: string;

  @IsOptional()
  @IsIn(['PUBLISHED', 'DRAFT', 'ARCHIVED'])
  status?: 'PUBLISHED' | 'DRAFT' | 'ARCHIVED';
}

export class UpdateAnnouncementDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(4000)
  content?: string;

  @IsOptional()
  @IsIn(['NORMAL', 'IMPORTANT', 'URGENT'])
  priority?: 'NORMAL' | 'IMPORTANT' | 'URGENT';

  @IsOptional()
  @IsBoolean()
  isPinned?: boolean;

  @IsOptional()
  @IsString()
  startsAt?: string;

  @IsOptional()
  @IsString()
  endsAt?: string;

  @IsOptional()
  @IsIn(['PUBLISHED', 'DRAFT', 'ARCHIVED'])
  status?: 'PUBLISHED' | 'DRAFT' | 'ARCHIVED';
}

export class CreateFaqDto {
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  question!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(3000)
  answer!: string;

  @IsOptional()
  @IsIn(['GENERAL', 'DARSHAN', 'DRESS_CODE', 'FACILITIES'])
  category?: 'GENERAL' | 'DARSHAN' | 'DRESS_CODE' | 'FACILITIES';

  @IsOptional()
  @IsInt()
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;
}

export class UpdateFaqDto {
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  question?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(3000)
  answer?: string;

  @IsOptional()
  @IsIn(['GENERAL', 'DARSHAN', 'DRESS_CODE', 'FACILITIES'])
  category?: 'GENERAL' | 'DARSHAN' | 'DRESS_CODE' | 'FACILITIES';

  @IsOptional()
  @IsInt()
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;
}

export class UpdateFacilitiesAndVisitorInfoDto {
  @IsOptional()
  @IsArray()
  facilities?: string[];

  @IsOptional()
  @IsObject()
  visitorInfo?: Record<string, any>;
}

export class AddTempleStaffDto {
  @IsOptional()
  @IsString()
  @MaxLength(20)
  phoneNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  email?: string;

  @IsIn(['ADMINISTRATOR', 'EDITOR', 'VIEWER'])
  role!: 'ADMINISTRATOR' | 'EDITOR' | 'VIEWER';
}

export class UpdateTempleStaffRoleDto {
  @IsIn(['OWNER', 'ADMINISTRATOR', 'EDITOR', 'VIEWER'])
  role!: 'OWNER' | 'ADMINISTRATOR' | 'EDITOR' | 'VIEWER';

  @IsOptional()
  @IsIn(['APPROVED', 'PENDING', 'REJECTED', 'REVOKED'])
  status?: 'APPROVED' | 'PENDING' | 'REJECTED' | 'REVOKED';
}
