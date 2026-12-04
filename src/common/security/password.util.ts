import * as crypto from 'crypto';
import * as bcrypt from 'bcryptjs';
import { BadRequestException } from '@nestjs/common';

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 256;

const COMMON_PASSWORDS = new Set([
  '123456789012345',
  '1234567890123456',
  '000000000000000',
  '111111111111111',
  'password1234567',
  'password12345678',
  'qwertyuiop12345',
  'saranamayyappa1',
  'saranamayyappa123',
  'ayyappasaranam1',
  'letmein12345678',
  'welcome12345678',
  'admin1234567890',
]);

export function validatePasswordPolicy(password: string, confirmPassword?: string): void {
  if (typeof password !== 'string' || password.length === 0) {
    throw new BadRequestException('Password is required.');
  }

  const charCount = Array.from(password).length;
  if (charCount < MIN_PASSWORD_LENGTH) {
    throw new BadRequestException(
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`,
    );
  }

  if (charCount > MAX_PASSWORD_LENGTH) {
    throw new BadRequestException(
      `Password must not exceed ${MAX_PASSWORD_LENGTH} characters.`,
    );
  }

  if (confirmPassword !== undefined && password !== confirmPassword) {
    throw new BadRequestException('Password and Confirm Password do not match.');
  }

  const lower = password.toLowerCase().trim();
  if (COMMON_PASSWORDS.has(lower)) {
    throw new BadRequestException(
      'This password is too common. Please choose a more unique passphrase.',
    );
  }

  // Reject single-character repetition (e.g. "aaaaaaaaaaaaaaa")
  if (new Set(Array.from(password)).size <= 2) {
    throw new BadRequestException(
      'Password is too repetitive. Please use a more varied passphrase.',
    );
  }

  // Reject simple sequential digits
  if (/^(0123456789|9876543210)+/.test(password)) {
    throw new BadRequestException(
      'Password cannot be a simple sequential pattern.',
    );
  }
}

export async function hashPassword(password: string): Promise<{ hash: string; algo: string }> {
  try {
    const salt = crypto.randomBytes(16).toString('hex');
    const N = 16384;
    const r = 8;
    const p = 1;
    const keylen = 64;

    const derivedKey = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(
        Buffer.from(password, 'utf8'),
        Buffer.from(salt, 'hex'),
        keylen,
        { N, r, p },
        (err, key) => {
          if (err) reject(err);
          else resolve(key);
        },
      );
    });

    return {
      hash: `scrypt$${N}$${r}$${p}$${salt}$${derivedKey.toString('hex')}`,
      algo: 'scrypt',
    };
  } catch (err) {
    const bcryptHash = await bcrypt.hash(password, 10);
    return {
      hash: bcryptHash,
      algo: 'bcrypt',
    };
  }
}

export async function persistUserPassword(
  prisma: any,
  userId: number,
  hash: string,
  algo: string,
): Promise<void> {
  try {
    await prisma.appUser.update({
      where: { id: userId },
      data: {
        passwordHash: hash,
        passwordAlgo: algo,
        passwordUpdatedAt: new Date(),
      },
    });
  } catch {
    await prisma.appUser.update({
      where: { id: userId },
      data: {
        passwordHash: hash,
      },
    });
  }
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!password || !storedHash) return false;

  if (storedHash.startsWith('scrypt$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 6) return false;
    const N = parseInt(parts[1], 10);
    const r = parseInt(parts[2], 10);
    const p = parseInt(parts[3], 10);
    const saltHex = parts[4];
    const expectedHex = parts[5];
    if (!N || !r || !p || !saltHex || !expectedHex) return false;

    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const derivedKey = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(
        Buffer.from(password, 'utf8'),
        Buffer.from(saltHex, 'hex'),
        expectedBuf.length,
        { N, r, p },
        (err, key) => {
          if (err) reject(err);
          else resolve(key);
        },
      );
    });

    if (derivedKey.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derivedKey, expectedBuf);
  }

  // Legacy bcrypt compatibility
  if (storedHash.startsWith('$2a$') || storedHash.startsWith('$2b$') || storedHash.startsWith('$2y$')) {
    return bcrypt.compare(password, storedHash);
  }

  return false;
}
