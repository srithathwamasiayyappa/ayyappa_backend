import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import {
  AdminReviewPaymentAccountDto,
  CreateOrUpdatePaymentAccountDto,
  SubmitPaymentAccountDto,
  UploadPaymentAccountDocDto,
} from './dto/pooja-payment.dto';
import { PrivateDocumentService } from './private-document.service';

export function buildUpiPayload(params: {
  upiId: string;
  payeeName: string;
  amountInr?: number;
  bookingReference?: string;
}): string {
  const qs = new URLSearchParams();
  qs.set('pa', params.upiId.trim());
  qs.set('pn', params.payeeName.trim().slice(0, 80));
  qs.set('cu', 'INR');
  if (params.amountInr !== undefined && params.amountInr > 0) {
    qs.set('am', Number(params.amountInr).toFixed(2));
  }
  if (params.bookingReference) {
    qs.set('tn', `Saranam Ayyappa ${params.bookingReference}`.slice(0, 80));
  }
  return `upi://pay?${qs.toString()}`;
}

export function extractUpiPayeeFromPayload(payload: string): string | null {
  try {
    if (!payload.toLowerCase().startsWith('upi://pay?')) return null;
    const query = payload.slice(payload.indexOf('?') + 1);
    const params = new URLSearchParams(query);
    return params.get('pa')?.trim() || null;
  } catch {
    return null;
  }
}

@Injectable()
export class TemplePaymentAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly privateDocs: PrivateDocumentService,
  ) {}

  async listTempleAccounts(templeId: number) {
    const accounts = await this.prisma.templePaymentAccount.findMany({
      where: { templeId },
      include: {
        versions: { orderBy: { versionNumber: 'desc' } },
        documents: {
          select: {
            id: true,
            versionId: true,
            docType: true,
            fileName: true,
            mimeType: true,
            status: true,
            createdAt: true,
          },
        },
      },
      orderBy: { id: 'desc' },
    });

    return accounts.map((acc) => ({
      ...acc,
      versions: acc.versions.map((v) => this.sanitizeVersion(v)),
    }));
  }

  async createOrDraftAccount(
    templeId: number,
    userId: number,
    dto: CreateOrUpdatePaymentAccountDto,
  ) {
    const temple = await this.prisma.temple.findUnique({ where: { id: templeId } });
    if (!temple) throw new NotFoundException('Temple not found');

    this.validateAccountDetails(dto);

    const enabledMethods = dto.enabledMethods || ['UPI', 'BANK_TRANSFER'];
    const account = await this.prisma.templePaymentAccount.create({
      data: {
        templeId,
        status: 'DRAFT',
        primaryMethod: dto.primaryMethod || 'UPI',
        enabledMethodsJson: JSON.stringify(enabledMethods),
        createdByUserId: userId,
      },
    });

    const version = await this.createVersionRecord(account.id, templeId, 1, 'DRAFT', dto, userId);

    return {
      account,
      version: this.sanitizeVersion(version),
    };
  }

  async requestAccountChange(
    templeId: number,
    accountId: number,
    userId: number,
    dto: CreateOrUpdatePaymentAccountDto,
  ) {
    const account = await this.prisma.templePaymentAccount.findUnique({
      where: { id: accountId },
      include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
    });
    if (!account || account.templeId !== templeId) {
      throw new NotFoundException('Temple payment account not found');
    }

    this.validateAccountDetails(dto);

    const nextVersionNumber = (account.versions[0]?.versionNumber || 0) + 1;
    // Immutable versioning: never overwrite existing APPROVED version!
    const newVersion = await this.createVersionRecord(
      accountId,
      templeId,
      nextVersionNumber,
      'SUBMITTED',
      dto,
      userId,
      new Date(),
    );

    // Notify Super Admin / review queue while preserving activeVersionId until approved
    const admins = await this.prisma.templeMembership.findMany({
      where: { templeId, status: 'APPROVED', role: 'OWNER' },
      select: { userId: true },
    });
    if (admins.length > 0) {
      await this.prisma.ownerNotification.createMany({
        data: admins.map((a) => ({
          userId: a.userId,
          title: 'Payment Account Change Submitted',
          message: `Version #${nextVersionNumber} of temple payment destination is submitted for Super Admin review.`,
          type: 'INFO',
        })),
      });
    }

    return {
      accountId,
      previousActiveVersionId: account.activeVersionId,
      pendingVersion: this.sanitizeVersion(newVersion),
    };
  }

  async uploadSupportingDocument(
    templeId: number,
    accountId: number,
    userId: number,
    dto: UploadPaymentAccountDocDto,
  ) {
    const account = await this.prisma.templePaymentAccount.findUnique({
      where: { id: accountId },
    });
    if (!account || account.templeId !== templeId) {
      throw new NotFoundException('Temple payment account not found');
    }

    const version = await this.prisma.templePaymentAccountVersion.findUnique({
      where: { id: dto.versionId },
    });
    if (!version || version.accountId !== accountId) {
      throw new NotFoundException('Payment account version not found');
    }

    const stored = this.privateDocs.validateAndStoreBase64('payment_account', dto.base64Data);

    const doc = await this.prisma.templePaymentAccountDocument.create({
      data: {
        accountId,
        versionId: version.id,
        uploadedByUserId: userId,
        docType: dto.docType,
        storageKey: stored.storageKey,
        fileName: dto.fileName,
        mimeType: stored.mimeType,
        sha256Hash: stored.sha256Hash,
        byteSize: stored.byteSize,
        status: 'UPLOADED',
      },
    });

    return {
      id: doc.id,
      docType: doc.docType,
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      status: doc.status,
      createdAt: doc.createdAt,
    };
  }

  async submitForApproval(
    templeId: number,
    accountId: number,
    userId: number,
    dto: SubmitPaymentAccountDto,
  ) {
    const account = await this.prisma.templePaymentAccount.findUnique({
      where: { id: accountId },
    });
    if (!account || account.templeId !== templeId) {
      throw new NotFoundException('Temple payment account not found');
    }

    const version = await this.prisma.templePaymentAccountVersion.findUnique({
      where: { id: dto.versionId },
    });
    if (!version || version.accountId !== accountId) {
      throw new NotFoundException('Payment account version not found');
    }

    if (!['DRAFT', 'MORE_INFORMATION_REQUIRED'].includes(version.status)) {
      throw new ConflictException(`Version in ${version.status} status cannot be submitted`);
    }

    const docsCount = await this.prisma.templePaymentAccountDocument.count({
      where: { accountId, versionId: version.id },
    });
    if (docsCount === 0) {
      throw new BadRequestException(
        'At least one supporting authorization/bank verification document is required before submission',
      );
    }

    const updatedVersion = await this.prisma.templePaymentAccountVersion.update({
      where: { id: version.id },
      data: {
        status: 'SUBMITTED',
        submittedByUserId: userId,
        submittedAt: new Date(),
      },
    });

    if (!account.activeVersionId) {
      await this.prisma.templePaymentAccount.update({
        where: { id: accountId },
        data: { status: 'SUBMITTED' },
      });
    }

    return {
      accountId,
      version: this.sanitizeVersion(updatedVersion),
    };
  }

  // ============================================================================
  // SUPER ADMIN REVIEW
  // ============================================================================

  async adminListAccounts(status?: string) {
    const accounts = await this.prisma.templePaymentAccount.findMany({
      where: status ? { status } : {},
      include: {
        versions: { orderBy: { versionNumber: 'desc' } },
        documents: {
          select: {
            id: true,
            versionId: true,
            docType: true,
            fileName: true,
            mimeType: true,
            status: true,
            createdAt: true,
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    return accounts.map((acc) => ({
      ...acc,
      versions: acc.versions.map((v) => this.sanitizeVersion(v)),
    }));
  }

  async adminReviewAccount(
    accountId: number,
    adminId: number,
    dto: AdminReviewPaymentAccountDto,
    ipAddress?: string,
  ) {
    const account = await this.prisma.templePaymentAccount.findUnique({
      where: { id: accountId },
      include: { versions: { orderBy: { versionNumber: 'desc' } } },
    });
    if (!account) throw new NotFoundException('Temple payment account not found');

    const targetVersion = dto.versionId
      ? account.versions.find((v) => v.id === dto.versionId)
      : account.versions[0];

    if (!targetVersion) {
      throw new NotFoundException('Target payment account version not found');
    }

    const now = new Date();

    if (dto.decision === 'APPROVED') {
      // Mark any prior active version as SUPERSEDED
      if (account.activeVersionId && account.activeVersionId !== targetVersion.id) {
        await this.prisma.templePaymentAccountVersion.update({
          where: { id: account.activeVersionId },
          data: { status: 'SUPERSEDED', revokedAt: now },
        });
      }

      await this.prisma.templePaymentAccountVersion.update({
        where: { id: targetVersion.id },
        data: {
          status: 'APPROVED',
          reviewedByAdminId: adminId,
          reviewedAt: now,
          reviewReason: dto.reason,
          activatedAt: now,
        },
      });

      await this.prisma.templePaymentAccount.update({
        where: { id: accountId },
        data: {
          status: 'APPROVED',
          activeVersionId: targetVersion.id,
        },
      });
    } else {
      await this.prisma.templePaymentAccountVersion.update({
        where: { id: targetVersion.id },
        data: {
          status: dto.decision,
          reviewedByAdminId: adminId,
          reviewedAt: now,
          reviewReason: dto.reason,
          ...(dto.decision === 'REVOKED' || dto.decision === 'SUSPENDED'
            ? { revokedAt: now }
            : {}),
        },
      });

      if (
        ['SUSPENDED', 'REVOKED'].includes(dto.decision) ||
        account.activeVersionId === null ||
        account.activeVersionId === targetVersion.id
      ) {
        await this.prisma.templePaymentAccount.update({
          where: { id: accountId },
          data: {
            status: dto.decision,
            ...(dto.decision === 'REVOKED' || dto.decision === 'SUSPENDED'
              ? { activeVersionId: null }
              : {}),
          },
        });
      }
    }

    await this.prisma.adminAuditLog.create({
      data: {
        adminId,
        action: `PAYMENT_ACCOUNT_${dto.decision}`,
        targetType: 'temple_payment_account_versions',
        targetId: String(targetVersion.id),
        detailsJson: JSON.stringify({
          accountId,
          templeId: account.templeId,
          versionNumber: targetVersion.versionNumber,
          reason: dto.reason,
        }),
        ipAddress: ipAddress || null,
      },
    });

    await this.prisma.ownerNotification.createMany({
      data: [
        {
          userId: account.createdByUserId,
          title: `Payment Account ${dto.decision}`,
          message: `Temple payment destination v${targetVersion.versionNumber} was marked ${dto.decision}: ${dto.reason}`,
          type: dto.decision === 'APPROVED' ? 'APPROVAL' : 'REJECTION',
        },
      ],
    });

    return this.listTempleAccounts(account.templeId);
  }

  async getActiveApprovedDestination(templeId: number) {
    const account = await this.prisma.templePaymentAccount.findFirst({
      where: { templeId, status: 'APPROVED', activeVersionId: { not: null } },
      include: { versions: true },
    });
    if (!account || !account.activeVersionId) return null;

    const version = account.versions.find(
      (v) => v.id === account.activeVersionId && v.status === 'APPROVED',
    );
    if (!version) return null;

    return {
      accountId: account.id,
      versionId: version.id,
      versionNumber: version.versionNumber,
      primaryMethod: account.primaryMethod,
      enabledMethods: JSON.parse(account.enabledMethodsJson || '["UPI","BANK_TRANSFER"]'),
      accountHolderName: version.accountHolderName,
      legalEntityName: version.legalEntityName,
      bankName: version.bankName,
      branchName: version.branchName,
      accountNumberMasked: version.accountNumberMasked,
      ifscCode: version.ifscCode,
      accountType: version.accountType,
      authorizedContactPhone: version.authorizedContactPhone,
      upiId: version.upiId,
      upiDisplayName: version.upiDisplayName,
      upiOwnerName: version.upiOwnerName,
      paymentInstructions: version.paymentInstructions,
    };
  }

  async readAccountDocumentForAdmin(docId: number, adminId: number, ipAddress?: string) {
    const doc = await this.prisma.templePaymentAccountDocument.findUnique({
      where: { id: docId },
    });
    if (!doc) throw new NotFoundException('Payment account document not found');

    await this.privateDocs.logAccess({
      documentScope: 'PAYMENT_ACCOUNT_DOC',
      documentId: doc.id,
      storageKey: doc.storageKey,
      actorAdminId: adminId,
      actorRole: 'SUPER_ADMIN',
      purpose: 'Payment account verification review',
      ipAddress,
    });

    const buffer = this.privateDocs.readDecryptedDocument('payment_account', doc.storageKey);
    return {
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      buffer,
    };
  }

  private validateAccountDetails(dto: CreateOrUpdatePaymentAccountDto) {
    if (dto.accountNumber && dto.confirmAccountNumber !== dto.accountNumber) {
      throw new BadRequestException('accountNumber and confirmAccountNumber must match');
    }
    if (dto.accountNumber && !dto.ifscCode) {
      throw new BadRequestException('IFSC code is required when bank account number is provided');
    }
    if (!dto.accountNumber && !dto.upiId) {
      throw new BadRequestException('Provide at least bank account details or a UPI ID');
    }
    if (dto.uploadedQrPayload && dto.upiId) {
      const payloadUpi = extractUpiPayeeFromPayload(dto.uploadedQrPayload);
      if (!payloadUpi || payloadUpi.toLowerCase() !== dto.upiId.trim().toLowerCase()) {
        throw new BadRequestException(
          'Uploaded QR payload UPI ID does not match the configured temple UPI ID',
        );
      }
    }
  }

  private async createVersionRecord(
    accountId: number,
    templeId: number,
    versionNumber: number,
    status: string,
    dto: CreateOrUpdatePaymentAccountDto,
    userId: number,
    submittedAt?: Date,
  ) {
    const masked = dto.accountNumber
      ? `XXXX${dto.accountNumber.slice(-4)}`
      : null;
    const encrypted = dto.accountNumber
      ? this.privateDocs.encryptSecretString(dto.accountNumber)
      : null;
    const verifiedUpiPayload = dto.upiId
      ? buildUpiPayload({
          upiId: dto.upiId,
          payeeName: dto.upiDisplayName || dto.legalEntityName || 'Temple Trust',
        })
      : null;

    return this.prisma.templePaymentAccountVersion.create({
      data: {
        accountId,
        templeId,
        versionNumber,
        status,
        accountHolderName: dto.accountHolderName ?? null,
        legalEntityName: dto.legalEntityName ?? null,
        bankName: dto.bankName ?? null,
        branchName: dto.branchName ?? null,
        accountNumberEncrypted: encrypted,
        accountNumberMasked: masked,
        ifscCode: dto.ifscCode ? dto.ifscCode.toUpperCase() : null,
        accountType: dto.accountType ?? null,
        authorizedContactPhone: dto.authorizedContactPhone ?? null,
        upiId: dto.upiId ?? null,
        upiDisplayName: dto.upiDisplayName ?? null,
        upiOwnerName: dto.upiOwnerName ?? null,
        verifiedUpiPayload,
        paymentInstructions: dto.paymentInstructions ?? null,
        submittedByUserId: submittedAt ? userId : null,
        submittedAt: submittedAt ?? null,
      },
    });
  }

  private sanitizeVersion(v: any) {
    const { accountNumberEncrypted, ...rest } = v;
    return rest;
  }
}
