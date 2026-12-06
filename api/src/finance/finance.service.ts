import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { z } from 'zod';
import { ProfilesService } from '../profiles/profiles.service';
import { auditFinance } from './finance-audit';
import {
  discountedCart,
  type FinanceState,
  invoiceReminder,
  seedFinance,
} from './finance.seed';
import type {
  FinanceAction,
  FinanceOrder,
  FinanceSnapshot,
  Invoice,
} from './finance.types';
import { parseAction, profileId } from './finance.validation';
import { MerchantSettingsService } from './merchant-settings.service';

export const FINANCE_OPTIONS = Symbol('FINANCE_OPTIONS');
export interface FinanceOptions {
  directory?: string;
  now?: () => Date;
}

const moneySchema = z.number().int().min(0).max(100_000_000_000);
const itemSchema = z.object({
  description: z.string().min(1),
  quantity: z.number().int().min(1),
  priceKopecks: moneySchema,
});
const dateSchema = z.iso.datetime();
const stateSchema = z.object({
  version: z.literal(1),
  profiles: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        kind: z.string(),
        initials: z.string(),
        rules: z.object({
          minAmountKopecks: z.number().int().min(100).max(100_000_000),
          maxDiscountPercent: z.number().int().min(0).max(50),
          invoiceTtlHours: z.number().int().min(1).max(168),
        }),
      }),
    )
    .min(1),
  orders: z.array(
    z.object({
      id: z.string(),
      number: z.string(),
      profileId: z.string(),
      orderKey: z.string(),
      customer: z.object({ name: z.string(), email: z.string() }),
      description: z.string(),
      items: z.array(itemSchema).min(1),
      amountKopecks: moneySchema,
      createdAt: dateSchema,
      status: z.enum(['succeeded', 'canceled', 'pending']),
      method: z.enum(['bank_card', 'sbp', 'sberbank']),
      paymentId: z.string(),
      cancellationReason: z.string().optional(),
      refundKopecks: moneySchema,
      signal: z.enum([
        'lost',
        'duplicate',
        'recovered',
        'retry_paid',
        'refunded',
        'none',
      ]),
      evidence: z.string(),
      source: z.literal('demo'),
    }),
  ),
  invoices: z.array(
    z.object({
      id: z.string(),
      profileId: z.string(),
      orderId: z.string(),
      customerName: z.string(),
      amountKopecks: moneySchema,
      discountPercent: z.number().int().min(0).max(50),
      status: z.enum(['draft', 'pending', 'paid', 'expired']),
      createdAt: dateSchema,
      expiresAt: dateSchema,
      reminder: z.string(),
      cart: z.array(itemSchema).min(1),
      url: z.string().nullable(),
      source: z.enum(['demo', 'mcp']),
    }),
  ),
  refunds: z.array(
    z.object({
      id: z.string(),
      orderId: z.string(),
      customerName: z.string(),
      amountKopecks: moneySchema,
      status: z.enum(['succeeded', 'pending']),
      createdAt: dateSchema,
      reason: z.string(),
      paymentId: z.string(),
      source: z.enum(['demo', 'mcp']),
    }),
  ),
  seededAt: dateSchema,
  updatedAt: dateSchema,
});

@Injectable()
export class FinanceService {
  private readonly directory: string;
  private readonly file: string;
  private readonly now: () => Date;
  private state?: FinanceState;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly profiles: ProfilesService,
    @Optional() @Inject(FINANCE_OPTIONS) options?: FinanceOptions,
    @Optional() private readonly merchantSettings?: MerchantSettingsService,
  ) {
    this.directory = resolve(
      options?.directory ?? process.env.FINANCE_DATA_DIR ?? '.data',
    );
    this.file = join(this.directory, 'finance-demo.v1.json');
    this.now = options?.now ?? (() => new Date());
  }

  currentTime(): Date {
    return new Date(this.now());
  }

  private async locked<T>(operation: () => Promise<T>): Promise<T> {
    const previous = this.queue;
    let release!: () => void;
    this.queue = new Promise<void>((done) => {
      release = done;
    });
    await previous;
    try {
      return await operation();
    } finally {
      release();
    }
  }

  private async load(): Promise<FinanceState> {
    if (this.state) return this.state;
    try {
      const state = stateSchema.parse(
        JSON.parse(await readFile(this.file, 'utf8')),
      );
      const ids = new Set(state.orders.map((row) => row.id));
      if (
        ids.size !== state.orders.length ||
        state.orders.some(
          (row) =>
            row.refundKopecks > row.amountKopecks ||
            row.items.reduce(
              (sum, item) => sum + item.priceKopecks * item.quantity,
              0,
            ) !== row.amountKopecks ||
            !state.profiles.some((profile) => profile.id === row.profileId),
        ) ||
        state.invoices.some(
          (invoice) =>
            !state.orders.some(
              (row) =>
                row.id === invoice.orderId &&
                row.profileId === invoice.profileId,
            ) ||
            invoice.cart.reduce(
              (sum, item) => sum + item.priceKopecks * item.quantity,
              0,
            ) !== invoice.amountKopecks,
        )
      ) {
        throw new Error('Ledger invariants failed');
      }
      this.state = state;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw new ServiceUnavailableException(
          'Не удалось прочитать демо-журнал. Проверьте файл finance-demo.v1.json; существующие данные не перезаписаны.',
        );
      }
      const state = seedFinance(this.profiles.list(), this.now());
      await this.persist(state);
      this.state = state;
    }
    return this.state;
  }

  private async persist(state: FinanceState): Promise<void> {
    const temporary = `${this.file}.${randomUUID()}.tmp`;
    try {
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      await writeFile(temporary, JSON.stringify(state, null, 2), {
        mode: 0o600,
      });
      await rename(temporary, this.file);
    } catch {
      await rm(temporary, { force: true }).catch(() => undefined);
      throw new ServiceUnavailableException(
        'Не удалось сохранить демо-журнал. Действие не применено; повторите запрос.',
      );
    }
  }

  private expire(state: FinanceState): boolean {
    let changed = false;
    for (const invoice of state.invoices) {
      if (
        (invoice.status === 'draft' || invoice.status === 'pending') &&
        Date.parse(invoice.expiresAt) <= this.now().getTime()
      ) {
        invoice.status = 'expired';
        changed = true;
      }
    }
    return changed;
  }

  private async view(
    state: FinanceState,
    id: string,
  ): Promise<FinanceSnapshot> {
    const merchantSettings = await this.merchantSettings?.list();
    const profiles = state.profiles.map((profile) => {
      const settings = merchantSettings?.find(
        (settings) => settings.profileId === profile.id,
      );
      if (!settings) return profile;
      const words = settings.name.match(/[\p{L}\p{N}]+/gu) ?? [];
      const initials =
        words.length > 1
          ? words
              .slice(0, 2)
              .map((word) => Array.from(word)[0] ?? '')
              .join('')
          : Array.from(words[0] ?? '')
              .slice(0, 2)
              .join('');
      return {
        ...profile,
        name: settings.name,
        kind: settings.kind,
        initials:
          settings.name === profile.name
            ? profile.initials
            : Array.from(initials.toUpperCase()).slice(0, 2).join('') ||
              profile.initials,
      };
    });
    const profile = profiles.find((item) => item.id === id);
    if (!profile)
      throw new NotFoundException(`Финансовый профиль ${id} не найден`);
    const invoices = state.invoices.filter((row) => row.profileId === id);
    const { orders, audit } = auditFinance(
      state.orders.filter((row) => row.profileId === id),
      invoices,
    );
    const source = this.profiles.get(id);
    const configured =
      merchantSettings?.find((settings) => settings.profileId === id)?.mcp
        .configured ??
      Boolean(
        process.env[source.payment.mcpTokenEnv]?.trim() ||
        process.env.YOOKASSA_MCP_TOKEN?.trim(),
      );
    return structuredClone({
      profile,
      profiles,
      orders: orders.sort(
        (a, b) =>
          b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
      ),
      invoices: [...invoices].sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      ),
      refunds: state.refunds
        .filter((row) => orders.some((order) => order.id === row.orderId))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      audit,
      connection: {
        configured,
        mode: 'demo' as const,
        label: configured
          ? 'MCP-токен задан · данные демо'
          : 'Демо-данные · MCP не настроен',
      },
      updatedAt: state.updatedAt,
    });
  }

  async snapshot(value?: unknown): Promise<FinanceSnapshot> {
    const id = profileId(value);
    this.profiles.get(id);
    return this.locked(async () => {
      const state = structuredClone(await this.load());
      if (this.expire(state)) {
        state.updatedAt = this.now().toISOString();
        await this.persist(state);
        this.state = state;
      }
      return this.view(state, id);
    });
  }

  async act(value: unknown): Promise<FinanceSnapshot> {
    const action = parseAction(value);
    const id = action.profileId ?? 'dvizh';
    this.profiles.get(id);
    return this.locked(async () => {
      const state = structuredClone(await this.load());
      this.expire(state);
      const snapshot = await this.view(state, id);
      switch (action.intent) {
        case 'prepare_invoices':
          this.prepare(state, snapshot, action);
          break;
        case 'confirm_invoice':
          this.confirm(state, snapshot, action.invoiceId);
          break;
        case 'simulate_payment':
          this.simulatePayment(state, snapshot, action.invoiceId);
          break;
        case 'approve_refund':
          this.approveRefund(state, snapshot, action.orderId);
          break;
        case 'update_rules':
          state.profiles.find((row) => row.id === id)!.rules = {
            minAmountKopecks: action.minAmountKopecks,
            maxDiscountPercent: action.maxDiscountPercent,
            invoiceTtlHours: action.invoiceTtlHours,
          };
          break;
      }
      state.updatedAt = this.now().toISOString();
      await this.persist(state);
      this.state = state;
      return this.view(state, id);
    });
  }

  private eligible(
    snapshot: FinanceSnapshot,
    orderId: string,
    discount: number,
  ): FinanceOrder {
    const order = snapshot.orders.find((row) => row.id === orderId);
    if (!order)
      throw new NotFoundException('Заказ не найден в выбранном профиле');
    if (order.signal !== 'lost' || order.status !== 'canceled')
      throw new ConflictException(
        'У заказа нет неподтверждённой потери. Повторный счёт не подготовлен.',
      );
    if (order.amountKopecks < snapshot.profile.rules.minAmountKopecks)
      throw new BadRequestException(
        'Сумма заказа ниже порога правила восстановления',
      );
    if (discount > snapshot.profile.rules.maxDiscountPercent)
      throw new BadRequestException(
        `Скидка превышает лимит профиля: ${snapshot.profile.rules.maxDiscountPercent}%`,
      );
    return order;
  }

  private prepare(
    state: FinanceState,
    snapshot: FinanceSnapshot,
    action: Extract<FinanceAction, { intent: 'prepare_invoices' }>,
  ): void {
    // Validate the entire batch before allocating invoice identifiers or writing data.
    const rows = action.orderIds.map((id) => {
      const order = this.eligible(snapshot, id, action.discountPercent);
      const existing = snapshot.invoices.find(
        (row) =>
          row.orderId === id &&
          (row.status === 'draft' || row.status === 'pending'),
      );
      if (existing && existing.discountPercent !== action.discountPercent)
        throw new ConflictException(
          'Для заказа уже есть активный счёт с другой скидкой',
        );
      return { order, existing };
    });
    for (const { order, existing } of rows) {
      if (existing) continue;
      const cart = discountedCart(order, action.discountPercent);
      const amountKopecks = cart.reduce(
        (sum, item) => sum + item.priceKopecks * item.quantity,
        0,
      );
      state.invoices.push({
        id: `invoice-${randomUUID()}`,
        profileId: snapshot.profile.id,
        orderId: order.id,
        customerName: order.customer.name,
        amountKopecks,
        discountPercent: action.discountPercent,
        status: 'draft',
        createdAt: this.now().toISOString(),
        expiresAt: new Date(
          this.now().getTime() +
            snapshot.profile.rules.invoiceTtlHours * 3_600_000,
        ).toISOString(),
        reminder: invoiceReminder(
          order,
          action.discountPercent,
          amountKopecks,
          snapshot.profile.rules.invoiceTtlHours,
        ),
        cart,
        url: null,
        source: 'demo',
      });
    }
  }

  private invoice(snapshot: FinanceSnapshot, id: string): Invoice {
    const invoice = snapshot.invoices.find((row) => row.id === id);
    if (!invoice)
      throw new NotFoundException('Счёт не найден в выбранном профиле');
    if (invoice.source !== 'demo')
      throw new ConflictException('Операция доступна только для демо-счетов');
    return invoice;
  }

  private confirm(
    state: FinanceState,
    snapshot: FinanceSnapshot,
    id: string,
  ): void {
    const invoice = this.invoice(snapshot, id);
    if (invoice.status === 'paid' || invoice.status === 'pending') return;
    if (invoice.status === 'expired')
      throw new ConflictException(
        'Срок счёта истёк; подготовьте новый черновик',
      );
    const order = this.eligible(
      snapshot,
      invoice.orderId,
      invoice.discountPercent,
    );
    const stored = state.invoices.find((row) => row.id === id)!;
    const ttlHours = snapshot.profile.rules.invoiceTtlHours;
    stored.status = 'pending';
    stored.expiresAt = new Date(
      this.now().getTime() + ttlHours * 3_600_000,
    ).toISOString();
    stored.reminder = invoiceReminder(
      order,
      invoice.discountPercent,
      invoice.amountKopecks,
      ttlHours,
    );
  }

  private simulatePayment(
    state: FinanceState,
    snapshot: FinanceSnapshot,
    id: string,
  ): void {
    const invoice = this.invoice(snapshot, id);
    if (invoice.status === 'paid') return;
    if (invoice.status !== 'pending')
      throw new ConflictException(
        'Сначала подтвердите действующий черновик счёта',
      );
    const original = snapshot.orders.find((row) => row.id === invoice.orderId)!;
    const payment: FinanceOrder = {
      ...structuredClone(original),
      id: `recovery-${invoice.id}`,
      number: `${original.number}-R`,
      description: `Восстановленная оплата: ${original.description}`,
      items: structuredClone(invoice.cart),
      amountKopecks: invoice.amountKopecks,
      createdAt: this.now().toISOString(),
      status: 'succeeded',
      method: 'sbp',
      paymentId: `demo_payment_${invoice.id}`,
      refundKopecks: 0,
      signal: 'recovered',
      evidence: '',
      source: 'demo',
    };
    delete payment.cancellationReason;
    state.orders.push(payment);
    state.invoices.find((row) => row.id === id)!.status = 'paid';
  }

  private approveRefund(
    state: FinanceState,
    snapshot: FinanceSnapshot,
    id: string,
  ): void {
    const order = snapshot.orders.find((row) => row.id === id);
    if (!order)
      throw new NotFoundException('Заказ не найден в выбранном профиле');
    if (
      snapshot.refunds.some(
        (row) => row.id === `refund-${id}` && row.status === 'succeeded',
      )
    )
      return;
    if (
      order.source !== 'demo' ||
      order.status !== 'succeeded' ||
      order.signal !== 'duplicate'
    )
      throw new ConflictException(
        'Возврат доступен только для невозвращённого демо-дубля',
      );
    const amountKopecks = order.amountKopecks - order.refundKopecks;
    state.refunds.push({
      id: `refund-${id}`,
      orderId: id,
      customerName: order.customer.name,
      amountKopecks,
      status: 'succeeded',
      createdAt: this.now().toISOString(),
      reason: 'Повторное списание — подтверждено владельцем в демо',
      paymentId: order.paymentId,
      source: 'demo',
    });
    state.orders.find((row) => row.id === id)!.refundKopecks += amountKopecks;
  }
}
