import { Module } from '@nestjs/common';
import { DharmaKarthaController } from './dharma-kartha.controller';
import { DharmaKarthaService } from './dharma-kartha.service';
import { DharmaKarthaM2Service } from './dharma-kartha-m2.service';
import { PrismaModule } from '../../database/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [DharmaKarthaController],
  providers: [DharmaKarthaService, DharmaKarthaM2Service],
  exports: [DharmaKarthaService, DharmaKarthaM2Service],
})
export class DharmaKarthaModule {}
