import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

interface KeyedOtpChallenge {
  phone: string;
  hmacDigest: string; // HMAC-SHA256 with pepper
  salt: string;
  expiresAt: number;
  attempts: number;
  lastSentAt: number;
}

// Secret Pepper loaded from environment; in non-prod falls back to process-local random secret
const HMAC_PEPPER =
  process.env.OTP_HMAC_SECRET ||
  (process.env.NODE_ENV === 'production'
    ? (() => {
        throw new Error('OTP_HMAC_SECRET must be set in production.');
      })()
    : crypto.randomBytes(32).toString('hex'));

// Persistent memory + shared temp-file store so multi-worker/restarted Passenger processes share challenges
const challengeStore = new Map<string, KeyedOtpChallenge>();
const STORE_FILE_PATH = path.join(os.tmpdir(), 'saranam_ayyappa_keyed_otp_store.json');

function loadStoreFromDisk(): void {
  try {
    if (!fs.existsSync(STORE_FILE_PATH)) return;
    const raw = fs.readFileSync(STORE_FILE_PATH, 'utf8');
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, KeyedOtpChallenge>;
    const now = Date.now();
    for (const [key, entry] of Object.entries(parsed)) {
      if (entry && typeof entry.expiresAt === 'number' && entry.expiresAt > now) {
        challengeStore.set(key, entry);
      }
    }
  } catch {}
}

function saveStoreToDisk(): void {
  try {
    const now = Date.now();
    const out: Record<string, KeyedOtpChallenge> = {};
    for (const [key, entry] of challengeStore.entries()) {
      if (entry.expiresAt > now) {
        out[key] = entry;
      }
    }
    fs.writeFileSync(STORE_FILE_PATH, JSON.stringify(out), 'utf8');
  } catch {}
}

loadStoreFromDisk();

// Clean expired challenges every 60 seconds
setInterval(() => {
  const now = Date.now();
  let changed = false;
  for (const [phone, entry] of challengeStore.entries()) {
    if (now > entry.expiresAt) {
      challengeStore.delete(phone);
      changed = true;
    }
  }
  if (changed) saveStoreToDisk();
}, 60000).unref();

export class KeyedOtpManager {
  /**
   * Generates a cryptographically strong HMAC-SHA256 digest of the 6-digit OTP
   */
  private static computeHmac(otp: string, salt: string): string {
    return crypto
      .createHmac('sha256', `${HMAC_PEPPER}:${salt}`)
      .update(otp)
      .digest('hex');
  }

  /**
   * Records a new OTP challenge with:
   * - 5-minute strict expiry
   * - 30s resend cooldown
   * - Max 3 attempts
   * - Unique random per-challenge salt
   */
  static saveChallenge(phoneNumber: string, otp: string): void {
    loadStoreFromDisk();
    const salt = crypto.randomBytes(16).toString('hex');
    const hmacDigest = this.computeHmac(otp, salt);

    challengeStore.set(phoneNumber, {
      phone: phoneNumber,
      hmacDigest,
      salt,
      expiresAt: Date.now() + 5 * 60 * 1000, // 5 minutes
      attempts: 0,
      lastSentAt: Date.now(),
    });
    saveStoreToDisk();
  }

  /**
   * Checks resend cooldown (30 seconds)
   */
  static getRemainingCooldown(phoneNumber: string): number {
    loadStoreFromDisk();
    const entry = challengeStore.get(phoneNumber);
    if (!entry) return 0;
    const elapsed = Date.now() - entry.lastSentAt;
    if (elapsed < 30000) {
      return Math.ceil((30000 - elapsed) / 1000);
    }
    return 0;
  }

  /**
   * Verifies OTP using constant-time comparison against HMAC digest
   */
  static verify(phoneNumber: string, inputOtp: string): { valid: boolean; reason?: string } {
    loadStoreFromDisk();
    const entry = challengeStore.get(phoneNumber);
    if (!entry) {
      return { valid: false, reason: 'No active OTP request found or code has expired. Please request a new OTP.' };
    }

    if (Date.now() > entry.expiresAt) {
      challengeStore.delete(phoneNumber);
      saveStoreToDisk();
      return { valid: false, reason: 'OTP has expired. Please request a new code.' };
    }

    if (entry.attempts >= 3) {
      challengeStore.delete(phoneNumber);
      saveStoreToDisk();
      return { valid: false, reason: 'Maximum attempts exceeded. Please request a new code.' };
    }

    const inputHmac = this.computeHmac(inputOtp.trim(), entry.salt);

    // Constant-time comparison to prevent timing attacks
    const hmacMatch = crypto.timingSafeEqual(
      Buffer.from(entry.hmacDigest, 'hex'),
      Buffer.from(inputHmac, 'hex')
    );

    if (!hmacMatch) {
      entry.attempts += 1;
      saveStoreToDisk();
      const remaining = 3 - entry.attempts;
      return {
        valid: false,
        reason: remaining > 0 ? `Invalid OTP. ${remaining} attempt(s) remaining.` : 'Maximum attempts exceeded.',
      };
    }

    // Atomic one-time consumption (prevent replay attack)
    challengeStore.delete(phoneNumber);
    saveStoreToDisk();
    return { valid: true };
  }
}

