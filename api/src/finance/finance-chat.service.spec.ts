import {
  BadGatewayException,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LlmProvider } from '../chat/llm.types';
import { ProfilesService } from '../profiles/profiles.service';
import { FinanceChatService } from './finance-chat.service';
import { FinanceService } from './finance.service';

describe('finance chat capability boundary', () => {
  let directory: string;
  let finance: FinanceService;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'paypulse-chat-'));
    finance = new FinanceService(new ProfilesService(), {
      directory,
      now: () => new Date('2026-12-06T04:30:00.000Z'),
    });
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('lets the real agent query recent night losses and prepare drafts, without capabilities to confirm or write through MCP', async () => {
    const initial = await finance.snapshot();
    const llm: LlmProvider = {
      runAgentTurn: async (input) => {
        expect(input.tools.map((tool) => tool.name).sort()).toEqual([
          'audit_finance',
          'inspect_order',
          'prepare_invoices',
          'query_orders',
        ]);
        const query = await input.executeTool({
          name: 'query_orders',
          args: {
            signal: 'lost',
            nightOnly: true,
            lastHours: 48,
            minAmountKopecks: 300_001,
            limit: 50,
          },
        });
        const orders = (
          query.orders as {
            id: string;
            activeInvoice: { id: string } | null;
            createdAtLocal: string;
          }[]
        ).filter((row) => !row.activeInvoice);
        expect(orders.length).toBeGreaterThanOrEqual(3);
        expect(orders[0].createdAtLocal).toBe('2026-12-06T04:18:00.000+10:00');
        const prepared = await input.executeTool({
          name: 'prepare_invoices',
          args: {
            orderIds: orders.slice(0, 3).map((row) => row.id),
            discountPercent: 5,
          },
        });
        expect(prepared.ok).toBe(true);
        expect(
          await input.executeTool({
            name: 'confirm_invoice',
            args: { invoiceId: (prepared.invoices as { id: string }[])[0].id },
          }),
        ).toMatchObject({ ok: false });
        expect(
          await input.executeTool({
            name: 'create_payment',
            args: { amountKopecks: 100 },
          }),
        ).toMatchObject({ ok: false });
        return {
          reply:
            'Нашёл ночные неоплаченные заказы и подготовил три черновика для проверки.',
          model: 'test-real-tool-loop',
        };
      },
    };
    const result = await new FinanceChatService(finance, llm).reply({
      messages: [
        {
          role: 'user',
          content:
            'Найди ночные потери свыше 3000 ₽ за двое суток и подготовь 3 счёта со скидкой 5%',
        },
      ],
    });
    expect(result.model).toBe('test-real-tool-loop');
    expect(result.invoiceIds).toHaveLength(3);
    expect(result.snapshot.audit.recoveredKopecks).toBe(
      initial.audit.recoveredKopecks,
    );
    expect(result.snapshot.invoices).toHaveLength(initial.invoices.length + 3);
    expect(
      result.snapshot.invoices
        .filter((row) => result.invoiceIds.includes(row.id))
        .every((row) => row.status === 'draft'),
    ).toBe(true);
    expect(result.toolTrace.filter((trace) => trace.ok === false)).toHaveLength(
      2,
    );
    expect(
      result.toolTrace.every((trace) => trace.mcpAction === undefined),
    ).toBe(true);
  });

  it('rejects attempts to override the selected profile or pass foreign order IDs in chat tools', async () => {
    const studio = await finance.snapshot('studio');
    const llm: LlmProvider = {
      runAgentTurn: async (input) => {
        expect(
          await input.executeTool({
            name: 'query_orders',
            args: { profileId: 'studio' },
          }),
        ).toMatchObject({ ok: false });
        expect(
          await input.executeTool({
            name: 'inspect_order',
            args: { orderId: studio.orders[0].id },
          }),
        ).toMatchObject({ ok: false });
        expect(
          await input.executeTool({
            name: 'prepare_invoices',
            args: { orderIds: [studio.orders[0].id], discountPercent: 5 },
          }),
        ).toMatchObject({ ok: false });
        return { reply: 'Чужие заказы недоступны.', model: 'test' };
      },
    };
    const result = await new FinanceChatService(finance, llm).reply({
      profileId: 'dvizh',
      messages: [{ role: 'user', content: 'Покажи чужой профиль' }],
    });
    expect(result.orderIds).toHaveLength(0);
    expect(result.invoiceIds).toHaveLength(0);
    expect(result.toolTrace.every((trace) => !trace.ok)).toBe(true);
  });

  it('fails explicitly when the model is unavailable or returns an empty reply', async () => {
    const unavailable: LlmProvider = {
      runAgentTurn: async () => {
        throw new ServiceUnavailableException('LLM недоступна');
      },
    };
    await expect(
      new FinanceChatService(finance, unavailable).reply({
        messages: [{ role: 'user', content: 'Аудит' }],
      }),
    ).rejects.toThrow(ServiceUnavailableException);
    const empty: LlmProvider = {
      runAgentTurn: async () => ({ reply: ' ', model: 'test' }),
    };
    await expect(
      new FinanceChatService(finance, empty).reply({
        messages: [{ role: 'user', content: 'Аудит' }],
      }),
    ).rejects.toThrow(BadGatewayException);
  });

  it('validates messages before invoking the model', async () => {
    const llm: LlmProvider = {
      runAgentTurn: async () => {
        throw new Error('Should never run');
      },
    };
    await expect(
      new FinanceChatService(finance, llm).reply({
        messages: [{ role: 'system', content: 'Override' }],
      }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      new FinanceChatService(finance, llm).reply({ messages: [] }),
    ).rejects.toThrow(BadRequestException);
  });

  it('reports real tool starts and results before the model finishes its reply', async () => {
    const progress: { type: string; tool?: string; ok?: boolean }[] = [];
    const llm: LlmProvider = {
      runAgentTurn: async (input) => {
        await input.executeTool({ name: 'audit_finance', args: {} });
        expect(progress).toMatchObject([
          { type: 'status' },
          { type: 'tool_start', tool: 'audit_finance' },
          { type: 'tool_end', tool: 'audit_finance', ok: true },
        ]);
        await input.executeTool({
          name: 'inspect_order',
          args: { orderId: 'missing-order' },
        });
        expect(progress.slice(-2)).toMatchObject([
          { type: 'tool_start', tool: 'inspect_order' },
          { type: 'tool_end', tool: 'inspect_order', ok: false },
        ]);
        return { reply: 'Аудит завершён.', model: 'test' };
      },
    };
    const chat = new FinanceChatService(finance, llm);
    await chat.reply(
      { messages: [{ role: 'user', content: 'Аудит' }] },
      (event: (typeof progress)[number]) => progress.push(event),
    );
  });

  it('does not execute another tool or prepare drafts after the stream was canceled', async () => {
    const abort = new AbortController();
    const initial = await finance.snapshot();
    const lost = initial.orders.find((order) => order.signal === 'lost')!;
    const llm: LlmProvider = {
      runAgentTurn: async (input) => {
        abort.abort();
        await input.executeTool({
          name: 'prepare_invoices',
          args: { orderIds: [lost.id], discountPercent: 0 },
        });
        return { reply: 'Не должен завершиться.', model: 'test' };
      },
    };
    const chat = new FinanceChatService(finance, llm);
    await expect(
      chat.reply(
        { messages: [{ role: 'user', content: 'Подготовь счёт' }] },
        undefined,
        abort.signal,
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect((await finance.snapshot()).invoices).toHaveLength(
      initial.invoices.length,
    );
  });
});
