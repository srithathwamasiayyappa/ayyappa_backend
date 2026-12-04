import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PrismaService } from '../database/prisma.service';

export interface MaintenanceJobReport {
  startedAt: string;
  finishedAt: string;
  expiredBookingHolds: number;
  expiredProductReservations: number;
  cleanedSessions: number;
  expiredVerifications: number;
  skippedDueToLock?: boolean;
}

@Injectable()
export class MaintenanceJobsService {
  private readonly logger = new Logger(MaintenanceJobsService.name);
  private readonly lockFilePath =
    process.env.JOBS_LOCK_FILE?.trim() || path.join(os.tmpdir(), 'saranam-maintenance-jobs.lock');

  constructor(private readonly prisma: PrismaService) {}

  private acquireLock(): boolean {
    try {
      const fd = fs.openSync(this.lockFilePath, 'wx');
      fs.writeFileSync(fd, `${process.pid}:${new Date().toISOString()}`);
      fs.closeSync(fd);
      return true;
    } catch {
      // Stale lock recovery (> 15 minutes old)
      try {
        const stat = fs.statSync(this.lockFilePath);
        if (Date.now() - stat.mtimeMs > 15 * 60 * 1000) {
          fs.unlinkSync(this.lockFilePath);
          const fd = fs.openSync(this.lockFilePath, 'wx');
          fs.writeFileSync(fd, `${process.pid}:${new Date().toISOString()}`);
          fs.closeSync(fd);
          return true;
        }
      } catch {}
      return false;
    }
  }

  private releaseLock(): void {
    try {
      if (fs.existsSync(this.lockFilePath)) fs.unlinkSync(this.lockFilePath);
    } catch {}
  }

  async runAll(now = new Date()): Promise<MaintenanceJobReport> {
    const startedAt = now.toISOString();
    if (!this.acquireLock()) {
      this.logger.warn('Maintenance jobs skipped: another worker holds the lock.');
      return {
        startedAt,
        finishedAt: new Date().toISOString(),
        expiredBookingHolds: 0,
        expiredProductReservations: 0,
        cleanedSessions: 0,
        expiredVerifications: 0,
        skippedDueToLock: true,
      };
    }

    try {
      const expiredBookingHolds = await this.expirePoojaBookingHolds(now);
      const expiredProductReservations = await this.expireProductReservations(now);
      const cleanedSessions = await this.cleanupExpiredSessions(now);
      const expiredVerifications = await this.expireStaleVerifications(now);

      const report: MaintenanceJobReport = {
        startedAt,
        finishedAt: new Date().toISOString(),
        expiredBookingHolds,
        expiredProductReservations,
        cleanedSessions,
        expiredVerifications,
      };
      this.logger.log(`Maintenance jobs summary: ${JSON.stringify(report)}`);
      return report;
    } finally {
      this.releaseLock();
    }
  }

  async expirePoojaBookingHolds(now = new Date()): Promise<number> {
    const candidates = await (this.prisma as any).poojaBooking.findMany({
      where: {
        status: { in: ['HOLD_PENDING', 'PENDING_PAYMENT', 'AWAITING_PAYMENT'] },
        holdExpiresAt: { lt: now },
      },
      take: 200,
    });

    let count = 0;
    for (const b of candidates || []) {
      const res = await (this.prisma as any).poojaBooking.updateMany({
        where: { id: b.id, status: b.status },
        data: { status: 'EXPIRED' },
      });
      count += res?.count ?? 1;
    }
    return count;
  }

  async expireProductReservations(now = new Date()): Promise<number> {
    const candidates = await (this.prisma as any).productReservation.findMany({
      where: {
        status: { in: ['RESERVED', 'HOLD_PENDING'] },
        holdExpiresAt: { lt: now },
      },
      take: 200,
    });

    let count = 0;
    for (const r of candidates || []) {
      const res = await (this.prisma as any).productReservation.updateMany({
        where: { id: r.id, status: r.status },
        data: { status: 'EXPIRED' },
      });
      if ((res?.count ?? 1) > 0 && r.productId && r.quantity) {
        await (this.prisma as any).templeProduct.updateMany({
          where: { id: r.productId, reservedStock: { gte: r.quantity } },
          data: {
            reservedStock: { decrement: r.quantity },
            availableStock: { increment: r.quantity },
          },
        });
      }
      count += res?.count ?? 1;
    }
    return count;
  }

  async cleanupExpiredSessions(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const [userRes, adminRes] = await Promise.all([
      (this.prisma as any).userSession.deleteMany({
        where: { expiresAt: { lt: cutoff } },
      }),
      (this.prisma as any).adminSession.deleteMany({
        where: { expiresAt: { lt: cutoff } },
      }),
    ]);
    return (userRes?.count ?? 0) + (adminRes?.count ?? 0);
  }

  async expireStaleVerifications(now = new Date()): Promise<number> {
    const res = await (this.prisma as any).devoteeIdentityVerification.updateMany({
      where: {
        status: 'VERIFIED',
        expiresAt: { lt: now },
      },
      data: { status: 'EXPIRED' },
    });
    return res?.count ?? 0;
  }
}
