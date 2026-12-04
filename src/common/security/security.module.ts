import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { JwtAuthGuard, RolesGuard, TempleOwnershipGuard } from './guards';
import { SharedRateLimitStore } from './shared-rate-limit.store';
import { TokenService } from './token.service';

@Global()
@Module({
  imports: [
    JwtModule.register({}),
    ThrottlerModule.forRootAsync({
      useFactory: () => ({
        throttlers: [
          {
            name: 'default',
            ttl: 60000,
            limit: 120,
          },
        ],
        storage: new SharedRateLimitStore(),
      }),
    }),
  ],
  providers: [
    TokenService,
    SharedRateLimitStore,
    JwtAuthGuard,
    RolesGuard,
    TempleOwnershipGuard,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [TokenService, SharedRateLimitStore, JwtModule, JwtAuthGuard, RolesGuard, TempleOwnershipGuard],
})
export class SecurityModule {}
