import { Module } from '@nestjs/common';
import { AdminBookingsController } from './bookings/admin-bookings.controller';
import { BookingsController } from './bookings/bookings.controller';
import { BookingsService } from './bookings/bookings.service';
import { CatalogController } from './catalog/catalog.controller';
import { ChatController } from './chat/chat.controller';
import { ChatService } from './chat/chat.service';
import { ChatToolsService } from './chat/chat-tools.service';
import { EnvModule } from './config/env.module';
import { FinanceModule } from './finance/finance.module';
import { HealthController } from './health/health.controller';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [EnvModule, PrismaModule, FinanceModule],
  controllers: [
    HealthController,
    CatalogController,
    BookingsController,
    AdminBookingsController,
    ChatController,
  ],
  providers: [
    BookingsService,
    ChatToolsService,
    ChatService,
  ],
})
export class AppModule {}
