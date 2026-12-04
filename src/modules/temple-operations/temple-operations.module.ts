import { Module } from '@nestjs/common';
import { PoojaBookingsModule } from '../pooja-bookings/pooja-bookings.module';
import { EventsStaffQrService } from './events-staff-qr.service';
import { ProductsInventoryService } from './products-inventory.service';
import { ReviewsSupportReportsService } from './reviews-support-reports.service';
import {
  AdminOperationsController,
  DevoteeOperationsController,
  DharmaKarthaOperationsController,
  PublicOperationsController,
} from './temple-operations.controller';

@Module({
  imports: [PoojaBookingsModule],
  controllers: [
    PublicOperationsController,
    DevoteeOperationsController,
    DharmaKarthaOperationsController,
    AdminOperationsController,
  ],
  providers: [
    ProductsInventoryService,
    EventsStaffQrService,
    ReviewsSupportReportsService,
  ],
  exports: [
    ProductsInventoryService,
    EventsStaffQrService,
    ReviewsSupportReportsService,
  ],
})
export class TempleOperationsModule {}
