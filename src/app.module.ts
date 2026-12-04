import { Module } from '@nestjs/common';
import { PrismaModule } from './database/prisma.module';
import { SecurityModule } from './common/security/security.module';
import { HealthModule } from './modules/health/health.module';
import { LanguagesModule } from './modules/languages/languages.module';
import { CategoriesModule } from './modules/categories/categories.module';
import { PanchangamModule } from './modules/panchangam/panchangam.module';
import { HomeModule } from './modules/home/home.module';
import { AdminModule } from './modules/admin/admin.module';
import { AuthModule } from './modules/auth/auth.module';
import { ContactModule } from './modules/contact/contact.module';
import { SplashModule } from './modules/splash/splash.module';
import { MasterModule } from './modules/master/master.module';
import { UsersModule } from './modules/users/users.module';
import { DharmaKarthaModule } from './modules/dharma-kartha/dharma-kartha.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { TemplesModule } from './modules/temples/temples.module';
import { PoojaBookingsModule } from './modules/pooja-bookings/pooja-bookings.module';
import { PoojaPaymentsModule } from './modules/pooja-payments/pooja-payments.module';
import { TempleOperationsModule } from './modules/temple-operations/temple-operations.module';
import { MaintenanceJobsService } from './jobs/maintenance-jobs.service';

@Module({
  imports: [
    PrismaModule,
    SecurityModule,
    HealthModule,
    LanguagesModule,
    CategoriesModule,
    PanchangamModule,
    HomeModule,
    AdminModule,
    AuthModule,
    ContactModule,
    SplashModule,
    MasterModule,
    UsersModule,
    DharmaKarthaModule,
    NotificationsModule,
    TemplesModule,
    PoojaBookingsModule,
    PoojaPaymentsModule,
    TempleOperationsModule,
  ],
  providers: [MaintenanceJobsService],
})
export class AppModule {}
