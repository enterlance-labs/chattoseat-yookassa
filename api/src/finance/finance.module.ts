import { Module } from '@nestjs/common';
import { GeminiLlmService } from '../chat/gemini-llm.service';
import { CHAT_LLM_PROVIDER } from '../chat/llm.types';
import { ProfilesService } from '../profiles/profiles.service';
import { YooKassaMcpService } from '../yookassa/yookassa-mcp.service';
import { FinanceChatService } from './finance-chat.service';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';
import { MerchantSettingsService } from './merchant-settings.service';

@Module({
  controllers: [FinanceController],
  providers: [
    ProfilesService,
    YooKassaMcpService,
    FinanceService,
    FinanceChatService,
    MerchantSettingsService,
    { provide: CHAT_LLM_PROVIDER, useClass: GeminiLlmService },
  ],
  exports: [ProfilesService, YooKassaMcpService, CHAT_LLM_PROVIDER],
})
export class FinanceModule {}
