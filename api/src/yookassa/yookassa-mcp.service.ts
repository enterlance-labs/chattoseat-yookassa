import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import type { Profile } from '../profiles/profile';
import { formatAmount, isPayment, McpPayment } from './payment-mapping';

// not_sent  — вызов до магазина не дошёл, операция точно не выполнена;
// rejected  — MCP явно отказал (ошибка инструмента или параметров);
// unknown   — ответа нет или он непонятен: платёж мог создаться.
export type McpOutcome = 'not_sent' | 'rejected' | 'unknown';

export class McpCallError extends Error {
  constructor(
    message: string,
    readonly outcome: McpOutcome,
  ) {
    super(message);
  }
}

export interface PaymentsPage {
  items: McpPayment[];
  next_cursor?: string;
}

const CALL_TIMEOUT_MS = 20_000;
const DEFINITE_REJECTIONS = new Set<number>([
  ErrorCode.InvalidParams,
  ErrorCode.MethodNotFound,
  ErrorCode.InvalidRequest,
]);

function parseToolResult(result: unknown): unknown {
  const value = result as {
    isError?: boolean;
    structuredContent?: unknown;
    content?: { type: string; text?: string }[];
  };
  const text = value.content
    ?.filter((part) => part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('\n');
  if (value.isError)
    throw new McpCallError(text || 'MCP ЮKassa вернул ошибку', 'rejected');
  if (value.structuredContent && typeof value.structuredContent === 'object')
    return value.structuredContent;
  if (!text) throw new McpCallError('MCP ЮKassa вернул пустой ответ', 'unknown');
  try {
    return JSON.parse(text);
  } catch {
    throw new McpCallError('MCP ЮKassa вернул ответ не в формате JSON', 'unknown');
  }
}

@Injectable()
export class YooKassaMcpService implements OnModuleDestroy {
  private readonly logger = new Logger(YooKassaMcpService.name);
  private readonly clients = new Map<string, Promise<Client>>();

  // Токен берётся из переменной профиля, а если она пуста — из общей.
  // На хакатоне магазин один, у реальных клиентов переменные будут разными.
  private credentials(profile: Profile) {
    const token =
      process.env[profile.payment.mcpTokenEnv]?.trim() ||
      process.env.YOOKASSA_MCP_TOKEN?.trim();
    if (!token)
      throw new McpCallError(
        `Не задан MCP-токен: ${profile.payment.mcpTokenEnv} или YOOKASSA_MCP_TOKEN`,
        'not_sent',
      );
    const url = process.env.YOOKASSA_MCP_URL?.trim() || 'https://mcp.yookassa.ru';
    return { token, url, gatewayId: profile.payment.gatewayId };
  }

  private client(profile: Profile): Promise<Client> {
    const { token, url, gatewayId } = this.credentials(profile);
    const key = `${url}|${gatewayId ?? ''}|${token}`;
    const cached = this.clients.get(key);
    if (cached) return cached;
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (gatewayId) headers['Mcp-Param-Gateway-Id'] = gatewayId;
    const client = new Client({ name: 'chattoseat-yookassa', version: '0.1.0' });
    const connecting = client
      .connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }))
      .then(() => client)
      .catch((error: unknown) => {
        this.clients.delete(key);
        this.logger.warn(`MCP connect failed: ${String(error)}`);
        throw new McpCallError('Не удалось подключиться к MCP ЮKassa', 'not_sent');
      });
    this.clients.set(key, connecting);
    return connecting;
  }

  private async call(profile: Profile, name: string, args: Record<string, unknown>) {
    const client = await this.client(profile);
    let result: unknown;
    try {
      result = await client.callTool({ name, arguments: args }, undefined, {
        timeout: CALL_TIMEOUT_MS,
      });
    } catch (error) {
      // После сбоя соединение может быть в неизвестном состоянии.
      const { token, url, gatewayId } = this.credentials(profile);
      this.clients.delete(`${url}|${gatewayId ?? ''}|${token}`);
      void client.close().catch(() => undefined);
      if (error instanceof McpError && DEFINITE_REJECTIONS.has(error.code))
        throw new McpCallError(error.message, 'rejected');
      this.logger.warn(`MCP ${name} failed: ${String(error)}`);
      throw new McpCallError(`MCP ЮKassa не ответил на ${name}`, 'unknown');
    }
    return parseToolResult(result);
  }

  async listTools(profile: Profile) {
    const client = await this.client(profile);
    return (await client.listTools()).tools;
  }

  async createPayment(
    profile: Profile,
    input: { amountKopecks: number; description: string },
  ): Promise<McpPayment> {
    const payment = await this.call(profile, 'create_payment', {
      amount: { value: formatAmount(input.amountKopecks), currency: 'RUB' },
      description: input.description,
    });
    if (!isPayment(payment))
      throw new McpCallError('create_payment вернул неожиданный ответ', 'unknown');
    return payment;
  }

  async getPayment(profile: Profile, id: string): Promise<McpPayment> {
    const payment = await this.call(profile, 'get_payment', { id });
    if (!isPayment(payment))
      throw new McpCallError('get_payment вернул неожиданный ответ', 'unknown');
    return payment;
  }

  async listPayments(
    profile: Profile,
    filter: { createdAtGte: Date; createdAtLte: Date; cursor?: string },
  ): Promise<PaymentsPage> {
    const page = (await this.call(profile, 'get_payments', {
      created_at_gte: filter.createdAtGte.toISOString(),
      created_at_lte: filter.createdAtLte.toISOString(),
      limit: 100,
      ...(filter.cursor ? { next_cursor: filter.cursor } : {}),
    })) as Partial<PaymentsPage>;
    if (!Array.isArray(page.items))
      throw new McpCallError('get_payments вернул неожиданный ответ', 'unknown');
    return { items: page.items.filter(isPayment), next_cursor: page.next_cursor };
  }

  async onModuleDestroy() {
    const clients = await Promise.allSettled(this.clients.values());
    await Promise.allSettled(
      clients.map((entry) => (entry.status === 'fulfilled' ? entry.value.close() : null)),
    );
  }
}
