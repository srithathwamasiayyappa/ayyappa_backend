import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import {
  AdminReviewKycDto,
  CreateVerificationPolicyDto,
  UploadKycDocumentDto,
  UpsertKycVerificationDto,
} from './dto/pooja-payment.dto';
import { PrivateDocumentService } from './private-document.service';

@Injectable()
export class KycVerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly privateDocs: PrivateDocumentService,
  ) {}

  async getEffectivePolicy(templeId?: number, serviceId?: number) {
    const policies = await this.prisma.verificationPolicy.findMany({
      where: { isActive: true },
      orderBy: { id: 'desc' },
    });

    const exact = policies.find(
      (p) => p.templeId === (templeId ?? null) && p.serviceId === (serviceId ?? null),
    );
    if (exact) return exact;

    if (templeId) {
      const templeLevel = policies.find((p) => p.templeId === templeId && p.serviceId === null);
      if (templeLevel) return templeLevel;
    }

    const platformDefault = policies.find((p) => p.templeId === null && p.serviceId === null);
    if (platformDefault) return platformDefault;

    return {
      id: null,
      templeId: templeId ?? null,
      serviceId: serviceId ?? null,
      requiresIdentityProof: false,
      requiresAddressProof: false,
      purposeDescription: 'No identity verification required for this service.',
      acceptedIdentityTypesJson: '["PASSPORT","DRIVING_LICENCE","VOTER_ID"]',
      acceptedAddressTypesJson: '["UTILITY_BILL","DRIVING_LICENCE","PASSPORT"]',
      validityDays: 365,
      retentionDays: 1095,
      minAge: 18,
      isActive: true,
    };
  }

  async createPolicy(dto: CreateVerificationPolicyDto, adminId: number, ipAddress?: string) {
    const created = await this.prisma.verificationPolicy.create({
      data: {
        templeId: dto.templeId ?? null,
        serviceId: dto.serviceId ?? null,
        requiresIdentityProof: dto.requiresIdentityProof,
        requiresAddressProof: dto.requiresAddressProof,
        purposeDescription: dto.purposeDescription,
        validityDays: dto.validityDays ?? 365,
        retentionDays: dto.retentionDays ?? 1095,
        minAge: dto.minAge ?? 18,
        isActive: true,
      },
    });

    await this.prisma.adminAuditLog.create({
      data: {
        adminId,
        action: 'CREATE_VERIFICATION_POLICY',
        targetType: 'verification_policies',
        targetId: String(created.id),
        detailsJson: JSON.stringify(dto),
        ipAddress: ipAddress || null,
      },
    });

    return created;
  }

  async getMyVerificationStatus(userId: number, templeId?: number, serviceId?: number) {
    const policy = await this.getEffectivePolicy(templeId, serviceId);
    const verification = await this.prisma.userIdentityVerification.findFirst({
      where: { userId },
      include: {
        documents: {
          where: { status: { not: 'REMOVED' } },
          select: {
            id: true,
            category: true,
            docType: true,
            maskedDocNumber: true,
            fileName: true,
            mimeType: true,
            status: true,
            createdAt: true,
          },
        },
      },
      orderBy: { id: 'desc' },
    });

    let effectiveStatus = verification?.status || (policy.requiresIdentityProof ? 'NOT_SUBMITTED' : 'NOT_REQUIRED');
    if (
      verification?.status === 'VERIFIED' &&
      verification.expiresAt &&
      verification.expiresAt < new Date()
    ) {
      effectiveStatus = 'EXPIRED';
    }

    return {
      policy,
      effectiveStatus,
      verification: verification
        ? { ...verification, status: effectiveStatus }
        : null,
    };
  }

  async upsertMyVerification(userId: number, dto: UpsertKycVerificationDto) {
    if (!dto.consentAccepted) {
      throw new BadRequestException('Verification privacy notice consent must be accepted');
    }

    const existing = await this.prisma.userIdentityVerification.findFirst({
      where: {
        userId,
        status: { in: ['DRAFT', 'MORE_INFORMATION_REQUIRED', 'REJECTED', 'EXPIRED'] },
      },
      orderBy: { id: 'desc' },
    });

    const policy = dto.policyId
      ? await this.prisma.verificationPolicy.findUnique({ where: { id: dto.policyId } })
      : null;

    if (existing) {
      return this.prisma.userIdentityVerification.update({
        where: { id: existing.id },
        data: {
          policyId: dto.policyId ?? existing.policyId,
          fullLegalName: dto.fullLegalName.trim(),
          verifiedMobile: dto.verifiedMobile ?? existing.verifiedMobile,
          verifiedEmail: dto.verifiedEmail ?? existing.verifiedEmail,
          addressLine: dto.addressLine ?? existing.addressLine,
          city: dto.city ?? existing.city,
          district: dto.district ?? existing.district,
          state: dto.state ?? existing.state,
          pinCode: dto.pinCode ?? existing.pinCode,
          consentVersion: dto.consentVersion || 'v1.0',
          consentPurpose: dto.consentPurpose || policy?.purposeDescription || 'Temple booking identity verification',
          consentedAt: new Date(),
          status: 'DRAFT',
        },
      });
    }

    return this.prisma.userIdentityVerification.create({
      data: {
        userId,
        policyId: dto.policyId ?? null,
        status: 'DRAFT',
        identityStatus: 'NOT_SUBMITTED',
        addressStatus: policy?.requiresAddressProof ? 'NOT_SUBMITTED' : 'NOT_REQUIRED',
        fullLegalName: dto.fullLegalName.trim(),
        verifiedMobile: dto.verifiedMobile ?? null,
        verifiedEmail: dto.verifiedEmail ?? null,
        addressLine: dto.addressLine ?? null,
        city: dto.city ?? null,
        district: dto.district ?? null,
        state: dto.state ?? null,
        pinCode: dto.pinCode ?? null,
        consentVersion: dto.consentVersion || 'v1.0',
        consentPurpose: dto.consentPurpose || policy?.purposeDescription || 'Temple booking identity verification',
        consentedAt: new Date(),
      },
    });
  }

  async uploadMyDocument(userId: number, dto: UploadKycDocumentDto) {
    const verification = await this.prisma.userIdentityVerification.findFirst({
      where: { userId },
      orderBy: { id: 'desc' },
    });
    if (!verification) {
      throw new NotFoundException('Please save personal details & privacy consent before uploading documents');
    }

    const stored = this.privateDocs.validateAndStoreBase64('kyc', dto.base64Data);

    const doc = await this.prisma.userVerificationDocument.create({
      data: {
        verificationId: verification.id,
        userId,
        category: dto.category,
        docType: dto.docType,
        maskedDocNumber: dto.maskedDocNumber ?? null,
        storageKey: stored.storageKey,
        fileName: dto.fileName,
        mimeType: stored.mimeType,
        sha256Hash: stored.sha256Hash,
        byteSize: stored.byteSize,
        status: 'UPLOADED',
      },
    });

    if (dto.category === 'IDENTITY_PROOF') {
      await this.prisma.userIdentityVerification.update({
        where: { id: verification.id },
        data: { identityStatus: 'SUBMITTED' },
      });
    } else if (dto.category === 'ADDRESS_PROOF') {
      await this.prisma.userIdentityVerification.update({
        where: { id: verification.id },
        data: { addressStatus: 'SUBMITTED' },
      });
    }

    return {
      id: doc.id,
      category: doc.category,
      docType: doc.docType,
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      status: doc.status,
      createdAt: doc.createdAt,
    };
  }

  async submitMyVerification(userId: number, templeId?: number, serviceId?: number) {
    const verification = await this.prisma.userIdentityVerification.findFirst({
      where: { userId },
      include: { documents: { where: { status: { not: 'REMOVED' } } } },
      orderBy: { id: 'desc' },
    });
    if (!verification) {
      throw new NotFoundException('Verification draft not found');
    }

    const policy = await this.getEffectivePolicy(templeId, serviceId);
    const hasIdentityDoc = verification.documents.some((d) => d.category === 'IDENTITY_PROOF');
    const hasAddressDoc = verification.documents.some((d) => d.category === 'ADDRESS_PROOF');

    if (!hasIdentityDoc) {
      throw new BadRequestException('Identity proof document is required before submission');
    }
    if (policy.requiresAddressProof && !hasAddressDoc) {
      throw new BadRequestException('Address proof document is required by temple/service policy');
    }

    return this.prisma.userIdentityVerification.update({
      where: { id: verification.id },
      data: {
        status: 'SUBMITTED',
        submittedAt: new Date(),
      },
    });
  }

  async assertEligibleForBooking(userId: number, templeId: number, serviceId: number) {
    const { policy, effectiveStatus, verification } = await this.getMyVerificationStatus(
      userId,
      templeId,
      serviceId,
    );

    if (!policy.requiresIdentityProof && !policy.requiresAddressProof) {
      return { required: false, verificationId: verification?.id ?? null };
    }

    if (effectiveStatus !== 'VERIFIED') {
      throw new ConflictException(
        `Identity verification required for this booking (current status: ${effectiveStatus})`,
      );
    }

    if (policy.requiresAddressProof && verification?.addressStatus !== 'VERIFIED') {
      throw new ConflictException('Address verification is required for this booking');
    }

    return { required: true, verificationId: verification!.id };
  }

  // ============================================================================
  // PRIVATE DOCUMENT ACCESS (STRICT USER / ADMIN ISOLATION)
  // ============================================================================

  async readOwnDocument(userId: number, docId: number, ipAddress?: string) {
    const doc = await this.prisma.userVerificationDocument.findUnique({ where: { id: docId } });
    if (!doc) throw new NotFoundException('Document not found');
    if (doc.userId !== userId) {
      throw new ForbiddenException('You do not have permission to access another devotee document');
    }

    await this.privateDocs.logAccess({
      documentScope: 'KYC_DOC',
      documentId: doc.id,
      storageKey: doc.storageKey,
      actorUserId: userId,
      actorRole: 'DEVOTEE',
      purpose: 'Devotee self-view',
      ipAddress,
    });

    const buffer = this.privateDocs.readDecryptedDocument('kyc', doc.storageKey);
    return { fileName: doc.fileName, mimeType: doc.mimeType, buffer };
  }

  async readDocumentAsAdmin(adminId: number, docId: number, ipAddress?: string) {
    const doc = await this.prisma.userVerificationDocument.findUnique({ where: { id: docId } });
    if (!doc) throw new NotFoundException('Document not found');

    await this.privateDocs.logAccess({
      documentScope: 'KYC_DOC',
      documentId: doc.id,
      storageKey: doc.storageKey,
      actorAdminId: adminId,
      actorRole: 'SUPER_ADMIN',
      purpose: 'Super Admin KYC verification review',
      ipAddress,
    });

    const buffer = this.privateDocs.readDecryptedDocument('kyc', doc.storageKey);
    return { fileName: doc.fileName, mimeType: doc.mimeType, buffer };
  }

  // ============================================================================
  // SUPER ADMIN REVIEW
  // ============================================================================

  async adminListVerifications(status?: string) {
    return this.prisma.userIdentityVerification.findMany({
      where: status ? { status } : {},
      include: {
        documents: {
          where: { status: { not: 'REMOVED' } },
          select: {
            id: true,
            category: true,
            docType: true,
            maskedDocNumber: true,
            fileName: true,
            mimeType: true,
            status: true,
            createdAt: true,
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async adminReviewVerification(
    verificationId: number,
    adminId: number,
    dto: AdminReviewKycDto,
    ipAddress?: string,
  ) {
    const existing = await this.prisma.userIdentityVerification.findUnique({
      where: { id: verificationId },
      include: { documents: true },
    });
    if (!existing) throw new NotFoundException('Identity verification request not found');

    const now = new Date();
    const validityDays = dto.validityDays ?? 365;
    const expiresAt =
      dto.decision === 'VERIFIED'
        ? new Date(now.getTime() + validityDays * 24 * 3600 * 1000)
        : existing.expiresAt;

    const updated = await this.prisma.userIdentityVerification.update({
      where: { id: verificationId },
      data: {
        status: dto.decision,
        identityStatus:
          dto.decision === 'VERIFIED'
            ? 'VERIFIED'
            : dto.decision === 'REJECTED'
              ? 'REJECTED'
              : existing.identityStatus,
        addressStatus:
          existing.addressStatus === 'NOT_REQUIRED'
            ? 'NOT_REQUIRED'
            : dto.decision === 'VERIFIED'
              ? 'VERIFIED'
              : dto.decision === 'REJECTED'
                ? 'REJECTED'
                : existing.addressStatus,
        verifiedAt: dto.decision === 'VERIFIED' ? now : null,
        expiresAt,
        reviewedByAdminId: adminId,
        reviewReason: dto.reason,
      },
    });

    await this.prisma.adminAuditLog.create({
      data: {
        adminId,
        action: `KYC_${dto.decision}`,
        targetType: 'user_identity_verifications',
        targetId: String(verificationId),
        detailsJson: JSON.stringify({ userId: existing.userId, reason: dto.reason }),
        ipAddress: ipAddress || null,
      },
    });

    await this.prisma.customerNotification.create({
      data: {
        userId: existing.userId,
        title: `Identity Verification ${dto.decision}`,
        message:
          dto.decision === 'VERIFIED'
            ? 'Your identity verification is approved. You may proceed with eligible pooja bookings.'
            : `Your identity verification status is ${dto.decision}: ${dto.reason}`,
        category: 'general',
      },
    });

    return updated;
  }
}
