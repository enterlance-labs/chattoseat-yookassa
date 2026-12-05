import { Module } from '@nestjs/common';
import { AdminBookingsController } from './bookings/admin-bookings.controller';
import { BookingsController } from './bookings/bookings.controller';
import { BookingsService } from './bookings/bookings.service';
import { CatalogController } from './catalog/catalog.controller';
import { EnvModule } from './config/env.module';
import { HealthController } from './health/health.controller';
import { PrismaModule } from './prisma/prisma.module';
import { ProfilesService } from './profiles/profiles.service';
import { YooKassaMcpService } from './yookassa/yookassa-mcp.service';

@Module({
  imports: [EnvModule, PrismaModule],
  controllers: [
    HealthController,
    CatalogController,
    BookingsController,
    AdminBookingsController,
  ],
  providers: [ProfilesService, BookingsService, YooKassaMcpService],
})
export class AppModule {}
