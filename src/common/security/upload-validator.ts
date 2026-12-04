import { BadRequestException } from '@nestjs/common';
import * as path from 'path';

export interface ValidatedImage {
  ext: 'jpg' | 'png' | 'webp';
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
}

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

/**
 * Validates an uploaded image buffer by inspecting magic bytes (file signature),
 * size bounds, and optional filename extension. Rejects executables, SVGs, HTML, etc.
 */
export function validateImageSignature(
  buffer: Buffer,
  originalName?: string,
  maxBytes = 10 * 1024 * 1024,
): ValidatedImage {
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new BadRequestException('Uploaded image payload is empty.');
  }
  if (buffer.length > maxBytes) {
    throw new BadRequestException(
      `Uploaded image exceeds maximum allowed size (${Math.floor(maxBytes / (1024 * 1024))}MB).`,
    );
  }

  if (originalName) {
    const ext = path.extname(originalName).toLowerCase();
    if (ext && !ALLOWED_EXTENSIONS.has(ext)) {
      throw new BadRequestException(
        `Unsupported file extension '${ext}'. Allowed: .jpg, .jpeg, .png, .webp.`,
      );
    }
  }

  // JPEG: FF D8 FF
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }

  // WebP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }

  throw new BadRequestException(
    'Invalid image file signature. Only genuine JPEG, PNG, and WebP images are permitted.',
  );
}

export function decodeAndValidateBase64Image(
  base64OrDataUri: string,
  maxBytes = 10 * 1024 * 1024,
): { buffer: Buffer; image: ValidatedImage } {
  if (!base64OrDataUri || typeof base64OrDataUri !== 'string') {
    throw new BadRequestException('Image data is required.');
  }
  const cleanBase64 = base64OrDataUri.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
  const buffer = Buffer.from(cleanBase64, 'base64');
  const image = validateImageSignature(buffer, undefined, maxBytes);
  return { buffer, image };
}
