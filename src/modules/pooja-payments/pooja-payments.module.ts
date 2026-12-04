import { Module } from '@nestjs/common';
import { PoojaBookingsModule } from '../pooja-bookings/pooja-bookings.module';
import { KycVerificationService } from './kyc-verification.service';
import { ManualPaymentService } from './manual-payment.service';
import {
  AdminPaymentController,
  DevoteeBookingPaymentController,
  DevoteeKycController,
  DharmaKarthaPaymentController,
  PublicVerificationPolicyController,
} from './pooja-payments.controller';
import { PrivateDocumentService } from './private-document.service';
import { TemplePaymentAccountsService } from './temple-payment-accounts.service';

@Module({
  imports: [PoojaBookingsModule],
  controllers: [
    PublicVerificationPolicyController,
    DevoteeKycController,
    DevoteeBookingPaymentController,
    DharmaKarthaPaymentController,
    AdminPaymentController,
  ],
  providers: [
    PrivateDocumentService,
    TemplePaymentAccountsService,
    KycVerificationService,
    ManualPaymentService,
  ],
  exports: [
    PrivateDocumentService,
    TemplePaymentAccountsService,
    KycVerificationService,
    ManualPaymentService,
  ],
})
export class PoojaPaymentsModule {}
