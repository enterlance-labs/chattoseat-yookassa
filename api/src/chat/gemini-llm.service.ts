import {
  BadGatewayException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { LlmProvider, LlmStepInput, LlmStepResult, ToolDeclaration } from './llm.types';

interface GeminiPart {
  text?: string;
  thought?: boolean;
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name: string; response: Record<string, unknown> };
  [key: string]: unknown;
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

interface GeminiResponse {
  candidates?: { content?: { parts?: GeminiPart[] } }[];
}

const DEFAULT_MODEL = 'gemini-3.5-flash';
const FALLBACK_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-flash-latest',
];
const MAX_TOOL_ROUNDS = 5;
const REQUEST_TIMEOUT_MS = 18_000;

function thinkingConfigFor(model: string): Record<string, unknown> | undefined {
  if (model.includes('3.5-flash') || model.includes('2.5-flash')) {
    return { thinkingBudget: 0 };
  }
  return undefined;
}

@Injectable()
export class GeminiLlmService implements LlmProvider {
  private readonly logger = new Logger(GeminiLlmService.name);

  private config() {
    const apiKey = (process.env.LLM_API_KEY ?? process.env.GEMINI_API_KEY)?.trim();
    if (!apiKey) {
      throw new ServiceUnavailableException(
        'Не задан ключ языковой модели: укажите LLM_API_KEY в окружении сервера',
      );
    }
    const primaryModel = process.env.LLM_MODEL?.trim() || DEFAULT_MODEL;
    const apiOrigin = (
      process.env.GEMINI_API_ORIGIN?.trim() || 'https://generativelanguage.googleapis.com'
    ).replace(/\/+$/, '');
    return { apiKey, primaryModel, apiOrigin };
  }

  async runAgentTurn(input: LlmStepInput): Promise<LlmStepResult> {
    const { apiKey, primaryModel, apiOrigin } = this.config();
    const contents: GeminiContent[] = input.messages.map((message) => ({
      role: message.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: message.content }],
    }));

    let activeModel = primaryModel;

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const { parts, usedModel } = await this.generateWithFallback(
        apiOrigin,
        apiKey,
        activeModel,
        input.systemInstruction,
        contents,
        input.tools,
      );
      activeModel = usedModel;

      const calls = parts.filter(
        (part): part is GeminiPart & { functionCall: NonNullable<GeminiPart['functionCall']> } =>
          Boolean(part.functionCall?.name),
      );

      if (calls.length === 0) {
        const reply = parts
          .filter((part) => !part.thought && typeof part.text === 'string')
          .map((part) => part.text)
          .join('')
          .trim();
        return {
          reply: reply || 'Уточните, пожалуйста, на какое мероприятие и сколько мест вы хотите записаться.',
          model: activeModel,
        };
      }

      // Сохраняем исходные parts модели целиком (включая возможный thoughtSignature).
      contents.push({ role: 'model', parts });

      const responseParts: GeminiPart[] = [];
      for (const part of calls) {
        const call = part.functionCall;
        const output = await input.executeTool({
          id: call.id,
          name: call.name,
          args: call.args ?? {},
        });
        responseParts.push({
          functionResponse: {
            ...(call.id ? { id: call.id } : {}),
            name: call.name,
            response: output,
          },
        });
      }
      contents.push({ role: 'user', parts: responseParts });
    }

    return {
      reply:
        'Не удалось завершить подбор за несколько шагов. Уточните, пожалуйста, мероприятие и количество мест.',
      model: activeModel,
    };
  }

  private async generateWithFallback(
    apiOrigin: string,
    apiKey: string,
    model: string,
    systemInstruction: string,
    contents: GeminiContent[],
    tools: ToolDeclaration[],
  ): Promise<{ parts: GeminiPart[]; usedModel: string }> {
    const candidates = [model, ...FALLBACK_MODELS.filter((m) => m !== model)];
    let lastError: unknown;

    for (const candidate of candidates) {
      try {
        const parts = await this.callGenerateContent(
          apiOrigin,
          apiKey,
          candidate,
          systemInstruction,
          contents,
          tools,
        );
        return { parts, usedModel: candidate };
      } catch (error) {
        lastError = error;
        this.logger.warn(`Gemini call failed on ${candidate}: ${String(error)}`);
      }
    }

    if (lastError instanceof BadGatewayException) throw lastError;
    throw new BadGatewayException('Языковая модель временно недоступна, попробуйте ещё раз');
  }

  private async callGenerateContent(
    apiOrigin: string,
    apiKey: string,
    model: string,
    systemInstruction: string,
    contents: GeminiContent[],
    tools: ToolDeclaration[],
  ): Promise<GeminiPart[]> {
    const thinkingConfig = thinkingConfigFor(model);
    const body: Record<string, unknown> = {
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents,
      tools: [{ functionDeclarations: tools }],
      generationConfig: {
        temperature: 0.2,
        ...(thinkingConfig ? { thinkingConfig } : {}),
      },
    };

    const url = `${apiOrigin}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new Error(`Таймаут или сбой сети LLM: ${String(error)}`);
    }

    if (!response.ok) {
      const details = await response.text().catch(() => '');
      if (response.status === 400 || response.status === 401 || response.status === 403) {
        this.logger.error(`Gemini rejected request (${response.status}): ${details.slice(0, 300)}`);
        throw new BadGatewayException('Ошибка обращения к языковой модели');
      }
      throw new Error(`Gemini HTTP ${response.status}`);
    }

    const data = (await response.json()) as GeminiResponse;
    const parts = data.candidates?.[0]?.content?.parts;
    if (!parts || parts.length === 0) {
      throw new Error('Модель вернула пустой ответ');
    }
    return parts;
  }
}
