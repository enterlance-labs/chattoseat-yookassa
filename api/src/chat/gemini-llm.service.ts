import {
  BadGatewayException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type {
  LlmProvider,
  LlmStepInput,
  LlmStepResult,
  ToolDeclaration,
  ToolParameterSchema,
} from './llm.types';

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

interface OpenAiToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments?: string | null };
}

interface OpenAiMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: OpenAiToolCall[];
  tool_call_id?: string;
  name?: string;
}

interface OpenAiResponse {
  model?: string;
  choices?: { message?: OpenAiMessage }[];
}

const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash';
const GEMINI_FALLBACK_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-flash-latest',
];
const MAX_TOOL_ROUNDS = 5;
const REQUEST_TIMEOUT_MS = 20_000;
const EMPTY_REPLY_FALLBACK =
  'Уточните, пожалуйста, на какое мероприятие и сколько мест вы хотите записаться.';

function thinkingConfigFor(model: string): Record<string, unknown> | undefined {
  if (model.includes('3.5-flash') || model.includes('2.5-flash')) {
    return { thinkingBudget: 0 };
  }
  return undefined;
}

function toJsonSchema(schema: ToolParameterSchema): Record<string, unknown> {
  const out: Record<string, unknown> = { type: schema.type.toLowerCase() };
  if (schema.description) out.description = schema.description;
  if (schema.enum?.length) out.enum = schema.enum;
  if (typeof schema.minimum === 'number') out.minimum = schema.minimum;
  if (typeof schema.maximum === 'number') out.maximum = schema.maximum;
  if (schema.items) out.items = toJsonSchema(schema.items);
  if (schema.properties) {
    out.properties = Object.fromEntries(
      Object.entries(schema.properties).map(([k, v]) => [k, toJsonSchema(v)]),
    );
  }
  if (schema.required?.length) out.required = schema.required;
  return out;
}

function toGeminiSchema(schema: ToolParameterSchema): Record<string, unknown> {
  const out: Record<string, unknown> = { type: schema.type };
  if (schema.description) out.description = schema.description;
  if (schema.enum?.length) out.enum = schema.enum;
  if (typeof schema.minimum === 'number') out.minimum = schema.minimum;
  if (typeof schema.maximum === 'number') out.maximum = schema.maximum;
  if (schema.items) out.items = toGeminiSchema(schema.items);
  if (schema.properties) {
    out.properties = Object.fromEntries(
      Object.entries(schema.properties).map(([k, v]) => [k, toGeminiSchema(v)]),
    );
  }
  if (schema.required?.length) out.required = schema.required;
  return out;
}

function safeJsonParse(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function callFingerprint(name: string, args: Record<string, unknown>): string {
  const keys = Object.keys(args).sort();
  return `${name}:${JSON.stringify(args, keys)}`;
}

@Injectable()
export class GeminiLlmService implements LlmProvider {
  private readonly logger = new Logger(GeminiLlmService.name);

  // Если LLM_BASE_URL указывает не на Google (например, локальная Ollama
  // http://localhost:11434/v1, LM Studio или OpenRouter), используем стандартный
  // OpenAI-совместимый /chat/completions. Иначе — нативный Gemini :generateContent.
  private resolveMode() {
    const baseUrl = process.env.LLM_BASE_URL?.trim().replace(/\/+$/, '') || '';
    const useOpenAiCompat =
      Boolean(baseUrl) && !baseUrl.includes('generativelanguage.googleapis.com');
    const apiKey = (process.env.LLM_API_KEY ?? process.env.GEMINI_API_KEY)?.trim() || '';
    const model = process.env.LLM_MODEL?.trim() || DEFAULT_GEMINI_MODEL;

    if (useOpenAiCompat) {
      return {
        kind: 'openai' as const,
        baseUrl,
        apiKey: apiKey || 'local-llm',
        model,
      };
    }

    if (!apiKey) {
      throw new ServiceUnavailableException(
        'Не задан ключ языковой модели: укажите LLM_API_KEY (или LLM_BASE_URL для локальной модели)',
      );
    }

    const geminiOrigin = (
      process.env.GEMINI_API_ORIGIN?.trim() || 'https://generativelanguage.googleapis.com'
    ).replace(/\/+$/, '');
    return {
      kind: 'gemini' as const,
      geminiOrigin,
      apiKey,
      model,
    };
  }

  async runAgentTurn(input: LlmStepInput): Promise<LlmStepResult> {
    const config = this.resolveMode();
    if (config.kind === 'openai') {
      return this.runOpenAiCompatible(config, input);
    }
    return this.runGeminiNative(config, input);
  }

  private async runOpenAiCompatible(
    config: { baseUrl: string; apiKey: string; model: string },
    input: LlmStepInput,
  ): Promise<LlmStepResult> {
    const messages: OpenAiMessage[] = [
      { role: 'system', content: input.systemInstruction },
      ...input.messages.map((m) => ({ role: m.role, content: m.content })),
    ];
    const tools = input.tools.map((tool) => ({
      type: 'function' as const,
      function: {
        name: tool.name,
        description: tool.description,
        parameters: toJsonSchema(tool.parameters),
      },
    }));

    let usedModel = config.model;
    const seenCalls = new Set<string>();

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const response = await this.callOpenAi(config, messages, tools);
      if (response.model) usedModel = response.model;
      const assistantMsg = response.choices?.[0]?.message;
      if (!assistantMsg) {
        throw new BadGatewayException('Языковая модель вернула пустой ответ');
      }

      const calls = assistantMsg.tool_calls ?? [];
      if (calls.length === 0) {
        if (!assistantMsg.content?.trim() && input.requireSubstantiveReply) {
          throw new BadGatewayException('Языковая модель вернула пустой ответ');
        }
        return {
          reply: assistantMsg.content?.trim() || EMPTY_REPLY_FALLBACK,
          model: usedModel,
        };
      }

      messages.push({
        role: 'assistant',
        content: assistantMsg.content ?? null,
        tool_calls: calls,
      });

      for (const call of calls) {
        const args = safeJsonParse(call.function.arguments);
        const fingerprint = callFingerprint(call.function.name, args);
        const output = seenCalls.has(fingerprint)
          ? {
              ok: false,
              instruction:
                'Ты уже вызывал этот инструмент с теми же параметрами в этом ходу. Не повторяй вызов — используй уже полученный результат и ответь покупателю текстом.',
            }
          : await input.executeTool({
              id: call.id,
              name: call.function.name,
              args,
            });
        seenCalls.add(fingerprint);
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          name: call.function.name,
          content: JSON.stringify(output),
        });
      }
    }

    if (input.requireSubstantiveReply) {
      throw new BadGatewayException('Языковая модель не завершила анализ за допустимое число шагов');
    }
    return {
      reply:
        'Не удалось завершить подбор за несколько шагов. Уточните, пожалуйста, мероприятие и количество мест.',
      model: usedModel,
    };
  }

  private async callOpenAi(
    config: { baseUrl: string; apiKey: string; model: string },
    messages: OpenAiMessage[],
    tools: unknown[],
  ): Promise<OpenAiResponse> {
    let response: Response;
    try {
      response = await fetch(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          temperature: 0.2,
          messages,
          tools,
          tool_choice: 'auto',
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.warn(`OpenAI-compatible LLM network error: ${String(error)}`);
      throw new BadGatewayException('Языковая модель временно недоступна, попробуйте ещё раз');
    }

    if (!response.ok) {
      const details = await response.text().catch(() => '');
      this.logger.warn(`OpenAI-compatible LLM HTTP ${response.status}: ${details.slice(0, 240)}`);
      throw new BadGatewayException('Ошибка обращения к языковой модели');
    }

    return (await response.json()) as OpenAiResponse;
  }

  private async runGeminiNative(
    config: { geminiOrigin: string; apiKey: string; model: string },
    input: LlmStepInput,
  ): Promise<LlmStepResult> {
    const contents: GeminiContent[] = input.messages.map((message) => ({
      role: message.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: message.content }],
    }));

    let activeModel = config.model;
    const seenCalls = new Set<string>();

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const { parts, usedModel } = await this.generateWithFallback(
        config.geminiOrigin,
        config.apiKey,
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
        if (!reply && input.requireSubstantiveReply) {
          throw new BadGatewayException('Языковая модель вернула пустой ответ');
        }
        return {
          reply: reply || EMPTY_REPLY_FALLBACK,
          model: activeModel,
        };
      }

      // Сохраняем исходные parts модели целиком (включая возможный thoughtSignature).
      contents.push({ role: 'model', parts });

      const responseParts: GeminiPart[] = [];
      for (const part of calls) {
        const call = part.functionCall;
        const args = call.args ?? {};
        const fingerprint = callFingerprint(call.name, args);
        const output = seenCalls.has(fingerprint)
          ? {
              ok: false,
              instruction:
                'Ты уже вызывал этот инструмент с теми же параметрами в этом ходу. Не повторяй вызов — используй уже полученный результат и ответь покупателю текстом.',
            }
          : await input.executeTool({
              id: call.id,
              name: call.name,
              args,
            });
        seenCalls.add(fingerprint);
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

    if (input.requireSubstantiveReply) {
      throw new BadGatewayException('Языковая модель не завершила анализ за допустимое число шагов');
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
    const candidates = [model, ...GEMINI_FALLBACK_MODELS.filter((m) => m !== model)];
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
      tools: [
        {
          functionDeclarations: tools.map((t) => ({
            name: t.name,
            description: t.description,
            parameters: toGeminiSchema(t.parameters),
          })),
        },
      ],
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
