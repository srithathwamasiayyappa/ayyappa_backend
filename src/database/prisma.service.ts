import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  private verificationColumnsEnsured = false;

  async ensureAppUserVerificationColumns() {
    if (this.verificationColumnsEnsured) return;
    try {
      const cols: any[] = await this.$queryRawUnsafe(
        `SELECT COLUMN_NAME AS colName
         FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'app_users'
           AND COLUMN_NAME IN ('email_verified', 'mobile_verified')`,
      );
      const existing = new Set((cols || []).map((c) => String(c.colName || c.COLUMN_NAME || '').toLowerCase()));
      if (!existing.has('email_verified')) {
        await this.$executeRawUnsafe(
          'ALTER TABLE app_users ADD COLUMN email_verified TINYINT(1) NOT NULL DEFAULT 0',
        );
      }
      if (!existing.has('mobile_verified')) {
        await this.$executeRawUnsafe(
          'ALTER TABLE app_users ADD COLUMN mobile_verified TINYINT(1) NOT NULL DEFAULT 0',
        );
      }
      this.verificationColumnsEnsured = true;
    } catch (err) {
      this.logger.warn(`Could not ensure verification columns: ${(err as Error).message}`);
    }
  }

  async onModuleInit() {
    try {
      await this.$connect();
      this.logger.log('Database connected successfully');
      await this.ensureAppUserVerificationColumns();
    } catch (err) {
      this.logger.warn(`Database connection failed: ${(err as Error).message}. Running with fallback memory/calculator mode.`);
    }
  }

  async onModuleDestroy() {
    try {
      await this.$disconnect();
    } catch (err) {
      // ignore
    }
  }
}
