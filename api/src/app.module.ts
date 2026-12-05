import { Module } from '@nestjs/common';
import { AdminBookingsController } from './bookings/admin-bookings.controller';
import { BookingsController } from './bookings/bookings.controller';
import { BookingsService } from './bookings/bookings.service';
import { CatalogController } from './catalog/catalog.controller';
import { ChatController } from './chat/chat.controller';
import { ChatService } from './chat/chat.service';
import { ChatToolsService } from './chat/chat-tools.service';
import { GeminiLlmService } from './chat/gemini-llm.service';
import { CHAT_LLM_PROVIDER } from './chat/llm.types';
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
    ChatController,
  ],
  providers: [
    ProfilesService,
    BookingsService,
    YooKassaMcpService,
    ChatToolsService,
    ChatService,
    { provide: CHAT_LLM_PROVIDER, useClass: GeminiLlmService },
  ],
})
export class AppModule {}
