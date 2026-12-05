import { Inject, Injectable } from '@nestjs/common';
import type { BookingView } from '../bookings/bookings.service';
import { ProfilesService } from '../profiles/profiles.service';
import type { ChatRequestDto } from './chat.dto';
import { CHAT_TOOLS, ChatToolsService, type ToolTraceItem } from './chat-tools.service';
import { CHAT_LLM_PROVIDER, type LlmProvider } from './llm.types';
import { buildSystemPrompt } from './system-prompt';

export interface ChatResponse {
  reply: string;
  model: string;
  bookings: BookingView[];
  toolTrace: ToolTraceItem[];
}

@Injectable()
export class ChatService {
  constructor(
    private readonly profiles: ProfilesService,
    private readonly tools: ChatToolsService,
    @Inject(CHAT_LLM_PROVIDER) private readonly llm: LlmProvider,
  ) {}

  async reply(input: ChatRequestDto): Promise<ChatResponse> {
    const profile = this.profiles.get(input.profileId);
    const now = new Date();
    const touchedBookings = new Map<string, BookingView>();
    const trace: ToolTraceItem[] = [];

    const context = {
      profile,
      sessionId: input.sessionId,
      messages: input.messages.map((m) => ({ role: m.role, content: m.content })),
      knownBookingIds: input.knownBookingIds ?? [],
      touchedBookings,
      trace,
      now,
    };

    const result = await this.llm.runAgentTurn({
      systemInstruction: buildSystemPrompt(profile, now),
      messages: context.messages,
      tools: CHAT_TOOLS,
      executeTool: (call) => this.tools.execute(call, context),
    });

    return {
      reply: result.reply,
      model: result.model,
      bookings: [...touchedBookings.values()],
      toolTrace: trace,
    };
  }
}
