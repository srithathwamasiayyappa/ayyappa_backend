import { Module } from '@nestjs/common';
import {
  AdminPoojaController,
  BookingsController,
  DharmaKarthaPoojaController,
  PoojaPublicController,
} from './pooja-bookings.controller';
import { PoojaBookingService } from './pooja-booking.service';
import { PoojaCatalogService } from './pooja-catalog.service';
import { PoojaFeatureFlagsService } from './pooja-feature-flags.service';

@Module({
  controllers: [
    PoojaPublicController,
    BookingsController,
    DharmaKarthaPoojaController,
    AdminPoojaController,
  ],
  providers: [
    PoojaFeatureFlagsService,
    PoojaCatalogService,
    PoojaBookingService,
  ],
  exports: [
    PoojaFeatureFlagsService,
    PoojaCatalogService,
    PoojaBookingService,
  ],
})
export class PoojaBookingsModule {}
