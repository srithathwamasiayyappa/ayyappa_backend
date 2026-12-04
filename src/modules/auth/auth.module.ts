import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { FirebaseAuthService } from './firebase-auth.service';
import { AuthSessionService } from './auth-session.service';
import { PrismaModule } from '../../database/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [AuthController],
  providers: [FirebaseAuthService, AuthSessionService],
  exports: [FirebaseAuthService, AuthSessionService],
})
export class AuthModule {}
