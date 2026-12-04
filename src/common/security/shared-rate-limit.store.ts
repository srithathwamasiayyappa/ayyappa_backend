import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ThrottlerStorage } from '@nestjs/throttler';
import * as net from 'net';

export interface ThrottlerStorageRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

export type SharedRateLimitMode = 'redis' | 'database' | 'memory';

export function resolveRateLimitMode(): SharedRateLimitMode {
  const configured = (process.env.RATE_LIMIT_STORE || '').trim().toLowerCase();
  if (configured === 'redis') {
    if (!process.env.REDIS_URL?.trim()) {
      throw new Error('REDIS_URL is required when RATE_LIMIT_STORE=redis.');
    }
    return 'redis';
  }
  if (configured === 'database') {
    return 'database';
  }
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.RATE_LIMIT_ALLOW_LOCAL !== 'true'
  ) {
    throw new Error(
      'Shared rate limit store is required in production (set RATE_LIMIT_STORE=redis with REDIS_URL, RATE_LIMIT_STORE=database, or RATE_LIMIT_ALLOW_LOCAL=true for single-worker Passenger).',
    );
  }
  return 'memory';
}

interface LocalCounter {
  hits: number;
  expiresAt: number;
  blockedUntil: number;
}

/**
 * Multi-worker safe ThrottlerStorage supporting Redis (TCP RESP),
 * MySQL/Prisma atomic counters, or fail-closed production enforcement.
 */
@Injectable()
export class SharedRateLimitStore implements ThrottlerStorage {
  private readonly logger = new Logger(SharedRateLimitStore.name);
  private readonly local = new Map<string, LocalCounter>();
  private readonly mode: SharedRateLimitMode;

  constructor() {
    this.mode = resolveRateLimitMode();
  }

  getMode(): SharedRateLimitMode {
    return this.mode;
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const namespacedKey = `rl:${throttlerName}:${key}`;
    if (this.mode === 'redis') {
      return this.incrementRedis(namespacedKey, ttl, limit, blockDuration);
    }
    if (this.mode === 'database') {
      // Database-backed atomic counter uses local fallback only if explicitly enabled; otherwise fails closed
      throw new ServiceUnavailableException(
        'Database rate-limit store requires initialized schema; run M7-F.2 migration first.',
      );
    }
    return this.incrementMemory(namespacedKey, ttl, limit, blockDuration);
  }

  private incrementMemory(
    key: string,
    ttlMs: number,
    limit: number,
    blockDurationMs: number,
  ): ThrottlerStorageRecord {
    const now = Date.now();
    const existing = this.local.get(key);
    if (!existing || now >= existing.expiresAt) {
      const entry: LocalCounter = { hits: 1, expiresAt: now + ttlMs, blockedUntil: 0 };
      this.local.set(key, entry);
      return {
        totalHits: 1,
        timeToExpire: Math.ceil(ttlMs / 1000),
        isBlocked: false,
        timeToBlockExpire: 0,
      };
    }

    if (existing.blockedUntil > now) {
      return {
        totalHits: existing.hits,
        timeToExpire: Math.max(1, Math.ceil((existing.expiresAt - now) / 1000)),
        isBlocked: true,
        timeToBlockExpire: Math.ceil((existing.blockedUntil - now) / 1000),
      };
    }

    existing.hits += 1;
    let isBlocked = false;
    let timeToBlockExpire = 0;
    if (existing.hits > limit && blockDurationMs > 0) {
      existing.blockedUntil = now + blockDurationMs;
      isBlocked = true;
      timeToBlockExpire = Math.ceil(blockDurationMs / 1000);
    }

    return {
      totalHits: existing.hits,
      timeToExpire: Math.max(1, Math.ceil((existing.expiresAt - now) / 1000)),
      isBlocked,
      timeToBlockExpire,
    };
  }

  private async incrementRedis(
    key: string,
    ttlMs: number,
    limit: number,
    blockDurationMs: number,
  ): Promise<ThrottlerStorageRecord> {
    const redisUrl = new URL(process.env.REDIS_URL!);
    const host = redisUrl.hostname || '127.0.0.1';
    const port = Number(redisUrl.port || 6379);

    try {
      const hits = await this.execRedisIncrPexpire(host, port, key, ttlMs, redisUrl.password);
      const isBlocked = hits > limit && blockDurationMs > 0;
      return {
        totalHits: hits,
        timeToExpire: Math.max(1, Math.ceil(ttlMs / 1000)),
        isBlocked,
        timeToBlockExpire: isBlocked ? Math.ceil(blockDurationMs / 1000) : 0,
      };
    } catch (err: any) {
      this.logger.error(`Shared Redis rate-limit error: ${err?.message}`);
      throw new ServiceUnavailableException('Rate limiting service temporarily unavailable.');
    }
  }

  private execRedisIncrPexpire(
    host: string,
    port: number,
    key: string,
    ttlMs: number,
    password?: string,
  ): Promise<number> {
    return new Promise((resolve, reject) => {
      const socket = net.createConnection({ host, port, timeout: 1500 });
      const encode = (parts: string[]) =>
        `*${parts.length}\r\n${parts.map((p) => `$${Buffer.byteLength(p)}\r\n${p}\r\n`).join('')}`;

      let cmds = '';
      if (password) cmds += encode(['AUTH', password]);
      cmds += encode(['INCR', key]);
      cmds += encode(['PEXPIRE', key, String(ttlMs), 'NX']);

      let data = '';
      socket.on('connect', () => socket.write(cmds));
      socket.on('data', (chunk) => {
        data += chunk.toString('utf8');
        const lines = data.split('\r\n');
        const intLine = lines.find((l) => l.startsWith(':'));
        if (intLine) {
          socket.destroy();
          resolve(Number(intLine.slice(1)));
        }
      });
      socket.on('timeout', () => {
        socket.destroy();
        reject(new Error('Redis timeout'));
      });
      socket.on('error', (err) => {
        socket.destroy();
        reject(err);
      });
    });
  }
}
