import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';

export const PAYMENT_METHODS = ['UPI', 'BANK_TRANSFER', 'OTHER_APPROVED'] as const;
export const ACCOUNT_TYPES = ['SAVINGS', 'CURRENT', 'TRUST'] as const;
export const PAYMENT_ACCOUNT_DOC_TYPES = [
  'CANCELLED_CHEQUE',
  'BANK_CONFIRMATION',
  'TRUST_AUTHORIZATION',
  'PAYMENT_AUTHORIZATION',
  'QR_IMAGE',
  'OTHER',
] as const;

export const KYC_DOC_CATEGORIES = ['IDENTITY_PROOF', 'ADDRESS_PROOF'] as const;
export const KYC_DOC_TYPES = [
  'PASSPORT',
  'DRIVING_LICENCE',
  'VOTER_ID',
  'UTILITY_BILL',
  'OTHER_APPROVED',
] as const;

export const DISPUTE_CATEGORIES = [
  'PAYMENT_NOT_VERIFIED',
  'INCORRECT_AMOUNT',
  'DUPLICATE_REF',
  'WRONG_DESTINATION',
  'EXPIRED_AFTER_PAYMENT',
  'REJECTED_AFTER_PAYMENT',
  'SERVICE_CANCELLED',
  'REFUND_NOT_RECEIVED',
  'INCORRECT_RECONCILIATION',
  'UNAUTHORIZED_ACCOUNT_CHANGE',
  'OTHER',
] as const;

export class CreateOrUpdatePaymentAccountDto {
  @IsOptional()
  @IsIn(['UPI', 'BANK_TRANSFER'])
  primaryMethod?: string;

  @IsOptional()
  @IsArray()
  @IsIn(['UPI', 'BANK_TRANSFER'], { each: true })
  enabledMethods?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(180)
  accountHolderName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  legalEntityName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  bankName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  branchName?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{9,18}$/, { message: 'Bank account number must be 9 to 18 digits' })
  accountNumber?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{9,18}$/, { message: 'Confirm bank account number must be 9 to 18 digits' })
  confirmAccountNumber?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Z]{4}0[A-Z0-9]{6}$/, { message: 'Invalid IFSC format (e.g., SBIN0001234)' })
  ifscCode?: string;

  @IsOptional()
  @IsIn(ACCOUNT_TYPES)
  accountType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(25)
  authorizedContactPhone?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-zA-Z0-9.\-_]{2,64}@[a-zA-Z0-9]{2,64}$/, { message: 'Invalid UPI ID format' })
  upiId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  upiDisplayName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  upiOwnerName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  uploadedQrPayload?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1500)
  paymentInstructions?: string;
}

export class UploadPaymentAccountDocDto {
  @IsInt()
  @Min(1)
  versionId!: number;

  @IsIn(PAYMENT_ACCOUNT_DOC_TYPES)
  docType!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  fileName!: string;

  @IsString()
  @IsNotEmpty()
  base64Data!: string;
}

export class SubmitPaymentAccountDto {
  @IsInt()
  @Min(1)
  versionId!: number;
}

export class AdminReviewPaymentAccountDto {
  @IsIn(['APPROVED', 'REJECTED', 'MORE_INFORMATION_REQUIRED', 'SUSPENDED', 'REVOKED'])
  decision!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  versionId?: number;
}

export class CreateVerificationPolicyDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  templeId?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  serviceId?: number;

  @IsBoolean()
  requiresIdentityProof!: boolean;

  @IsBoolean()
  requiresAddressProof!: boolean;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  purposeDescription!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  validityDays?: number;

  @IsOptional()
  @IsInt()
  @Min(30)
  retentionDays?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  minAge?: number;
}

export class UpsertKycVerificationDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  policyId?: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(180)
  fullLegalName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(25)
  verifiedMobile?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  verifiedEmail?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  addressLine?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  district?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  state?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  pinCode?: string;

  @IsBoolean()
  consentAccepted!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  consentVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  consentPurpose?: string;
}

export class UploadKycDocumentDto {
  @IsIn(KYC_DOC_CATEGORIES)
  category!: string;

  @IsIn(KYC_DOC_TYPES)
  docType!: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  maskedDocNumber?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  fileName!: string;

  @IsString()
  @IsNotEmpty()
  base64Data!: string;
}

export class AdminReviewKycDto {
  @IsIn(['VERIFIED', 'REJECTED', 'MORE_INFORMATION_REQUIRED', 'REVOKED'])
  decision!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  validityDays?: number;
}

export class SubmitPaymentEvidenceDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  idempotencyKey!: string;

  @IsIn(PAYMENT_METHODS)
  paymentMethod!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  transactionRef!: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  submittedAmountInr!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  transferDate!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  transferTime?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  payerName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  maskedPayerAccount?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string;

  @IsBoolean()
  evidenceConfirmed!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  evidenceFileName?: string;

  @IsString()
  @IsNotEmpty()
  evidenceBase64Data!: string;
}

export class ApprovePaymentDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  receivedAmountInr!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  reconciliationRef!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  reconciliationDate!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  verificationMethod?: string;

  @IsBoolean()
  confirmedFundsReceived!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class RejectPaymentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

export class RequestPaymentInfoDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  message!: string;
}

export class RequestRefundDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  requestedAmountInr?: number;
}

export class ReviewRefundDto {
  @IsIn(['UNDER_REVIEW', 'APPROVED', 'REJECTED', 'REFUND_INITIATED', 'REFUND_VERIFIED', 'FAILED'])
  decision!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  notes!: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  approvedAmountInr?: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  refundMethod?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  refundTransactionRef?: string;
}

export class SubmitRefundEvidenceDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  refundTransactionRef!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  refundMethod!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  fileName!: string;

  @IsString()
  @IsNotEmpty()
  base64Data!: string;
}

export class CreateDisputeDto {
  @IsIn(DISPUTE_CATEGORIES)
  category!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  description!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  evidenceFileName?: string;

  @IsOptional()
  @IsString()
  evidenceBase64Data?: string;
}

export class ReviewDisputeDto {
  @IsIn(['UNDER_REVIEW', 'CLARIFICATION_REQUIRED', 'ESCALATED_TO_ADMIN', 'RESOLVED', 'CLOSED'])
  status!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  resolutionNote!: string;
}
