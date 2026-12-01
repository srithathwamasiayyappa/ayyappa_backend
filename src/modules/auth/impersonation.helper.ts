import * as crypto from 'crypto';

interface ImpersonationRecord {
  userId: number;
  role: 'CUSTOMER' | 'DHARMA_KARTHA';
  expiresAt: number;
}

const NONCE_STORE = new Map<string, ImpersonationRecord>();
const IMPERSONATION_TTL_MS = 60_000;

function getSecret(): string {
  return process.env.JWT_SECRET || process.env.ADMIN_IMPERSONATION_SECRET || 'ayyappa-admin-impersonation-secret-key';
}

export function createImpersonationToken(userId: number, role: 'CUSTOMER' | 'DHARMA_KARTHA'): string {
  const now = Date.now();
  for (const [k, v] of NONCE_STORE.entries()) {
    if (v.expiresAt < now) NONCE_STORE.delete(k);
  }
  const nonce = crypto.randomBytes(24).toString('hex');
  const expiresAt = now + IMPERSONATION_TTL_MS;
  NONCE_STORE.set(nonce, { userId, role, expiresAt });

  const payload = `${userId}:${role}:${expiresAt}:${nonce}`;
  const sig = crypto.createHmac('sha256', getSecret()).update(payload).digest('hex');
  return Buffer.from(`${payload}:${sig}`).toString('base64url');
}

export function consumeImpersonationToken(token: string): { userId: number; role: 'CUSTOMER' | 'DHARMA_KARTHA' } | null {
  try {
    const decoded = Buffer.from(token, 'base64url').toString('utf8');
    const parts = decoded.split(':');
    if (parts.length !== 5) return null;

    const [userIdStr, roleStr, expiresAtStr, nonce, sig] = parts;
    const payload = `${userIdStr}:${roleStr}:${expiresAtStr}:${nonce}`;
    const expectedSig = crypto.createHmac('sha256', getSecret()).update(payload).digest('hex');

    const sigBuf = Buffer.from(sig, 'hex');
    const expectedBuf = Buffer.from(expectedSig, 'hex');
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }

    const record = NONCE_STORE.get(nonce);
    if (!record) return null;
    NONCE_STORE.delete(nonce); // Single-use

    if (Date.now() > record.expiresAt) return null;
    return { userId: record.userId, role: record.role };
  } catch {
    return null;
  }
}
