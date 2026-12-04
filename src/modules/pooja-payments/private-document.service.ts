import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { execFileSync } from 'child_process';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaService } from '../../database/prisma.service';

const MAX_DOC_BYTES = 10 * 1024 * 1024; // 10 MB

export interface StoredPrivateDocument {
  storageKey: string;
  mimeType: string;
  ext: string;
  sha256Hash: string;
  byteSize: number;
}

@Injectable()
export class PrivateDocumentService {
  private readonly baseDir: string;
  private readonly encryptionKey: Buffer | null;

  constructor(private readonly prisma: PrismaService) {
    this.baseDir =
      process.env.PRIVATE_DOC_STORAGE_DIR?.trim() ||
      path.join(process.cwd(), 'apps', 'api', 'private_uploads', 'm5_docs');
    const rawKey = process.env.PRIVATE_DOC_ENCRYPTION_KEY;
    if (rawKey && rawKey.length >= 32) {
      this.encryptionKey = crypto.createHash('sha256').update(rawKey).digest();
    } else if (process.env.NODE_ENV === 'production') {
      this.encryptionKey = null; // Fail closed when encrypting/decrypting in production
    } else {
      // Ephemeral key in non-production when env var is omitted
      this.encryptionKey = crypto.createHash('sha256').update('dev-m5-ephemeral-doc-key').digest();
    }
  }

  validateAndStoreBase64(
    scope: 'kyc' | 'payment_account' | 'payment_evidence' | 'refund_evidence' | 'dispute_evidence',
    base64Data: string,
  ): StoredPrivateDocument {
    if (!base64Data || typeof base64Data !== 'string') {
      throw new BadRequestException('Document payload is required');
    }
    const clean = base64Data.replace(/^data:[^;]+;base64,/, '').trim();
    if (!clean) {
      throw new BadRequestException('Empty document payload');
    }

    const buffer = Buffer.from(clean, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_DOC_BYTES) {
      throw new BadRequestException('Document size must be between 1 byte and 10 MB');
    }

    const detected = this.detectMagicBytes(buffer);
    if (!detected) {
      throw new BadRequestException(
        'Unsupported or invalid file signature. Allowed formats: JPEG, PNG, WebP, or PDF.',
      );
    }

    if (process.env.MALWARE_SCAN_REQUIRED === 'true') {
      this.scanBufferWithScanner(buffer, detected.ext);
    }

    const sha256Hash = crypto.createHash('sha256').update(buffer).digest('hex');
    const storageKey = `${scope}_${crypto.randomUUID()}.${detected.ext}`;

    if (!this.encryptionKey) {
      throw new InternalServerErrorException(
        'Private document encryption key is not configured for production.',
      );
    }

    const targetDir = path.join(this.baseDir, scope);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    const resolved = path.resolve(targetDir, storageKey);
    if (!resolved.startsWith(path.resolve(targetDir) + path.sep)) {
      throw new BadRequestException('Invalid document storage key');
    }

    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    const encrypted = Buffer.concat([cipher.update(buffer), cipher.final()]);
    const authTag = cipher.getAuthTag();
    const payload = Buffer.concat([iv, authTag, encrypted]);

    fs.writeFileSync(resolved, payload);

    return {
      storageKey,
      mimeType: detected.mimeType,
      ext: detected.ext,
      sha256Hash,
      byteSize: buffer.length,
    };
  }

  private scanBufferWithScanner(buffer: Buffer, ext: string): void {
    const scannerPath = process.env.CLAMSCAN_PATH?.trim();
    if (!scannerPath || !fs.existsSync(scannerPath)) {
      throw new ServiceUnavailableException(
        'Document upload is disabled until server-side malware scanning is configured.',
      );
    }
    const tmpDir = path.join(this.baseDir, '_tmp_scan');
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true, mode: 0o700 });
    }
    const tempFile = path.join(tmpDir, `scan_${crypto.randomUUID()}.${ext}`);
    fs.writeFileSync(tempFile, buffer, { mode: 0o600 });
    try {
      execFileSync(scannerPath, ['--no-summary', tempFile], {
        timeout: 15000,
        windowsHide: true,
        stdio: 'pipe',
      });
    } catch (err: any) {
      if (err && err.status === 1) {
        const quarantineDir = path.join(this.baseDir, '_quarantine');
        if (!fs.existsSync(quarantineDir)) {
          fs.mkdirSync(quarantineDir, { recursive: true, mode: 0o700 });
        }
        try {
          fs.renameSync(tempFile, path.join(quarantineDir, path.basename(tempFile)));
        } catch {}
        throw new BadRequestException('Uploaded document failed malware scan and was quarantined.');
      }
      throw new ServiceUnavailableException('Malware scanning failed; upload rejected.');
    } finally {
      try {
        if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
      } catch {}
    }
  }

  encryptSecretString(plainText: string): string {
    if (!this.encryptionKey) {
      throw new InternalServerErrorException('Encryption key not configured');
    }
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    const enc = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
  }

  readDecryptedDocument(
    scope: 'kyc' | 'payment_account' | 'payment_evidence' | 'refund_evidence' | 'dispute_evidence',
    storageKey: string,
  ): Buffer {
    if (!this.encryptionKey) {
      throw new InternalServerErrorException('Encryption key not configured');
    }
    if (!storageKey || storageKey.includes('..') || storageKey.includes('/') || storageKey.includes('\\')) {
      throw new BadRequestException('Invalid storage key');
    }
    const targetDir = path.join(this.baseDir, scope);
    const resolved = path.resolve(targetDir, storageKey);
    if (!resolved.startsWith(path.resolve(targetDir) + path.sep) || !fs.existsSync(resolved)) {
      throw new BadRequestException('Private document not found');
    }

    const raw = fs.readFileSync(resolved);
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.encryptionKey, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  }

  async logAccess(params: {
    documentScope: string;
    documentId: number;
    storageKey: string;
    actorUserId?: number;
    actorAdminId?: number;
    actorRole: string;
    templeId?: number;
    purpose: string;
    ipAddress?: string;
  }) {
    await this.prisma.privateDocumentAccessLog.create({
      data: {
        documentScope: params.documentScope,
        documentId: params.documentId,
        storageKey: params.storageKey,
        actorUserId: params.actorUserId ?? null,
        actorAdminId: params.actorAdminId ?? null,
        actorRole: params.actorRole,
        templeId: params.templeId ?? null,
        purpose: params.purpose,
        ipAddress: params.ipAddress ?? null,
      },
    });
  }

  private detectMagicBytes(buf: Buffer): { mimeType: string; ext: string } | null {
    if (buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === '%PDF') {
      return { mimeType: 'application/pdf', ext: 'pdf' };
    }
    if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return { mimeType: 'image/jpeg', ext: 'jpg' };
    }
    if (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    ) {
      return { mimeType: 'image/png', ext: 'png' };
    }
    if (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return { mimeType: 'image/webp', ext: 'webp' };
    }
    return null;
  }
}
