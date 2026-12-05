import { createHash } from 'node:crypto';
import {
  BadGatewayException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { BookingsService, type BookingView } from '../bookings/bookings.service';
import { summarize } from '../bookings/booking-summary';
import { MAX_SEATS_PER_BOOKING } from '../bookings/create-booking.dto';
import { PrismaService } from '../prisma/prisma.service';
import type { Profile } from '../profiles/profile';
import { ProfilesService } from '../profiles/profiles.service';
import type { ToolCallRequest, ToolDeclaration } from './llm.types';

export interface ToolTraceItem {
  tool: string;
  label: string;
  mcpAction?: string;
  ok: boolean;
}

export interface ToolRunContext {
  profile: Profile;
  sessionId: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  knownBookingIds: string[];
  touchedBookings: Map<string, BookingView>;
  trace: ToolTraceItem[];
  now: Date;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TOOL_LABELS: Record<string, { label: string; mcpAction?: string }> = {
  list_events: { label: 'Каталог и остатки мест' },
  create_booking: { label: 'Резерв мест и счёт ЮKassa', mcpAction: 'create_payment' },
  check_booking_payment: { label: 'Сверка оплаты ЮKassa', mcpAction: 'get_payment' },
  preview_booking_cancellation: { label: 'Расчёт условий отмены' },
  confirm_booking_cancellation: { label: 'Отмена / заявка на возврат' },
};

function formatLocalDate(iso: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Vladivostok',
  }).format(new Date(iso));
}

function rubFromKopecks(kopecks: number): number {
  return Math.round(kopecks) / 100;
}

function asInteger(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value.trim());
  return null;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function hasPriorAssistantMessage(
  messages: { role: 'user' | 'assistant'; content: string }[],
): boolean {
  const lastUserIndex = messages.map((m) => m.role).lastIndexOf('user');
  if (lastUserIndex <= 0) return false;
  return messages.slice(0, lastUserIndex).some((m) => m.role === 'assistant');
}

function buildRequestKey(
  sessionId: string,
  userTurnCount: number,
  eventId: string,
  seats: number,
): string {
  const hash = createHash('sha256')
    .update(`${sessionId}|${userTurnCount}|${eventId}|${seats}`)
    .digest('hex')
    .slice(0, 32);
  return `chat_${hash}`;
}

function compactBooking(booking: BookingView) {
  return {
    bookingId: booking.id,
    eventId: booking.eventId,
    eventTitle: booking.eventTitle,
    seats: booking.seats,
    amountRub: rubFromKopecks(booking.amountKopecks),
    status: booking.status,
    paymentId: booking.paymentId,
    paymentUrl: booking.paymentUrl,
    paymentStatus: booking.paymentStatus,
    holdUntil: booking.holdUntil ? booking.holdUntil.toISOString() : null,
    ...(booking.syncError ? { syncError: booking.syncError } : {}),
  };
}

// Динамическая сборка схем инструментов под выбранный профиль:
// enum для eventId физически не даёт даже слабой локальной модели передать название вместо ID.
export function buildChatTools(profile: Profile): ToolDeclaration[] {
  const eventIds = profile.events.map((e) => e.id);
  return [
    {
      name: 'list_events',
      description:
        '[READ-ONLY] Возвращает актуальный каталог мероприятий площадки с ценами в рублях, датами и свободными местами (seatsLeft), а также правила резерва и возврата. Вызывай перед подбором, ответом о расписании/ценах или поиском альтернатив.',
      parameters: {
        type: 'OBJECT',
        properties: {
          minSeats: {
            type: 'INTEGER',
            minimum: 1,
            maximum: MAX_SEATS_PER_BOOKING,
            description: 'Необязательно: нужное количество мест для подсветки подходящих событий.',
          },
          maxPriceRub: {
            type: 'INTEGER',
            minimum: 1,
            description: 'Необязательно: максимальный бюджет в рублях за одно место.',
          },
        },
      },
    },
    {
      name: 'create_booking',
      description:
        '[WRITE — ТОЛЬКО ПОСЛЕ ЯВНОГО СОГЛАСИЯ] Резервирует места в БД и создаёт платёж ЮKassa через MCP (create_payment). ЗАПРЕЩЕНО вызывать до того, как ты показал покупателю сводку (мероприятие, дату, число мест, итоговую сумму) и получил его явное «да/бронируй» в следующем сообщении. Сумму и профиль считает сервер.',
      parameters: {
        type: 'OBJECT',
        properties: {
          eventId: {
            type: 'STRING',
            enum: eventIds,
            description: 'Точный идентификатор мероприятия из списка допустимых значений профиля.',
          },
          seats: {
            type: 'INTEGER',
            minimum: 1,
            maximum: MAX_SEATS_PER_BOOKING,
            description: `Целое число мест от 1 до ${MAX_SEATS_PER_BOOKING}.`,
          },
          contact: {
            type: 'STRING',
            description: 'Необязательно: имя, телефон или Telegram покупателя, если он их сообщил.',
          },
        },
        required: ['eventId', 'seats'],
      },
    },
    {
      name: 'check_booking_payment',
      description:
        '[READ-ONLY] Сверяет статус оплаты существующей брони с ЮKassa через MCP (get_payment / get_payments) и возвращает сохранённую ссылку на оплату без создания новой брони. НЕ передавай bookingId, если покупатель явно не назвал UUID — сервер сам проверит последнюю бронь текущей сессии.',
      parameters: {
        type: 'OBJECT',
        properties: {
          bookingId: {
            type: 'STRING',
            description:
              'Опционально: UUID брони, ТОЛЬКО если покупатель явно указал его в тексте. Иначе оставь пустым.',
          },
        },
      },
    },
    {
      name: 'preview_booking_cancellation',
      description:
        '[READ-ONLY] Безопасно проверяет статус брони и рассчитывает условия отмены и сумму возврата по правилам площадки без изменения данных. Вызывай первым шагом, когда покупатель просит отменить бронь или спрашивает условия возврата.',
      parameters: {
        type: 'OBJECT',
        properties: {
          bookingId: {
            type: 'STRING',
            description:
              'Опционально: UUID брони, ТОЛЬКО если покупатель явно указал его в тексте. Иначе оставь пустым.',
          },
        },
      },
    },
    {
      name: 'confirm_booking_cancellation',
      description:
        '[WRITE — ТОЛЬКО ПОСЛЕ ЯВНОГО СОГЛАСИЯ] Выполняет отмену после того, как покупатель ознакомился с условиями из preview_booking_cancellation и явно подтвердил отмену. Для неоплаченной брони снимает резерв мест; для оплаченной создаёт заявку на возврат, которую подтверждает администратор в /admin.',
      parameters: {
        type: 'OBJECT',
        properties: {
          bookingId: {
            type: 'STRING',
            description:
              'Опционально: UUID брони, ТОЛЬКО если покупатель явно указал его в тексте. Иначе оставь пустым.',
          },
        },
      },
    },
  ];
}

@Injectable()
export class ChatToolsService {
  private readonly logger = new Logger(ChatToolsService.name);

  constructor(
    private readonly profiles: ProfilesService,
    private readonly bookings: BookingsService,
    private readonly prisma: PrismaService,
  ) {}

  async execute(
    call: ToolCallRequest,
    ctx: ToolRunContext,
  ): Promise<Record<string, unknown>> {
    const meta = TOOL_LABELS[call.name] ?? { label: call.name };
    try {
      let result: Record<string, unknown>;
      switch (call.name) {
        case 'list_events':
          result = await this.listEvents(call.args, ctx);
          break;
        case 'create_booking':
          result = await this.createBooking(call.args, ctx);
          break;
        case 'check_booking_payment':
        case 'check_booking':
          result = await this.checkBooking(call.args, ctx);
          break;
        case 'preview_booking_cancellation':
          result = await this.cancelBooking(call.args, ctx, false);
          break;
        case 'confirm_booking_cancellation':
          result = await this.cancelBooking(call.args, ctx, true);
          break;
        case 'cancel_booking':
          result = await this.cancelBooking(
            call.args,
            ctx,
            call.args.confirmedByCustomer === true,
          );
          break;
        default:
          result = {
            ok: false,
            instruction: `Инструмент ${call.name} не существует. Используй только list_events, create_booking, check_booking_payment, preview_booking_cancellation или confirm_booking_cancellation.`,
          };
      }
      ctx.trace.push({
        tool: call.name,
        label: meta.label,
        ...(meta.mcpAction ? { mcpAction: meta.mcpAction } : {}),
        ok: result.ok !== false,
      });
      return result;
    } catch (error) {
      this.logger.warn(
        `Tool ${call.name} failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`,
      );
      ctx.trace.push({
        tool: call.name,
        label: meta.label,
        ...(meta.mcpAction ? { mcpAction: meta.mcpAction } : {}),
        ok: false,
      });
      return {
        ok: false,
        reason: error instanceof Error ? error.message : 'Внутренняя ошибка инструмента',
        instruction:
          'Операция не выполнена из-за ошибки сервера. Объясни покупателю ситуацию коротко и без технических секретов.',
      };
    }
  }

  private async listEvents(
    args: Record<string, unknown>,
    ctx: ToolRunContext,
  ): Promise<Record<string, unknown>> {
    const minSeats = asInteger(args.minSeats);
    const maxPriceRub = asInteger(args.maxPriceRub);
    const records = await this.bookings.forProfile(ctx.profile.id);
    const summary = summarize(ctx.profile.events, records, ctx.now);

    const events = ctx.profile.events.map((event, index) => {
      const seatsLeft = summary[index]?.seatsLeft ?? 0;
      const priceRub = rubFromKopecks(event.priceKopecks);
      const isFuture = Date.parse(event.startsAt) > ctx.now.getTime();
      const enoughSeats = minSeats ? seatsLeft >= minSeats : seatsLeft > 0;
      const withinBudget = maxPriceRub ? priceRub <= maxPriceRub : true;
      return {
        id: event.id,
        title: event.title,
        startsAt: event.startsAt,
        startsAtLocal: formatLocalDate(event.startsAt),
        venue: event.venue,
        summary: event.summary,
        priceRub,
        seatsLeft,
        capacity: event.capacity,
        open: isFuture && seatsLeft > 0,
        fitsRequest: isFuture && enoughSeats && withinBudget,
      };
    });

    const anyMatch = events.some((e) => e.fitsRequest);
    return {
      ok: true,
      profile: {
        id: ctx.profile.id,
        name: ctx.profile.brand.name,
        holdMinutes: ctx.profile.payment.holdMinutes,
        refund: ctx.profile.payment.refund,
      },
      events,
      ...(!anyMatch
        ? {
            instruction:
              'Точного совпадения по фильтру нет. Честно сообщи об этом и предложи ближайшие открытые альтернативы из списка events.',
          }
        : {}),
    };
  }

  private async createBooking(
    args: Record<string, unknown>,
    ctx: ToolRunContext,
  ): Promise<Record<string, unknown>> {
    const eventId = asString(args.eventId);
    const seats = asInteger(args.seats);
    const contact = asString(args.contact);

    if (!eventId || !seats || seats < 1 || seats > MAX_SEATS_PER_BOOKING) {
      return {
        ok: false,
        instruction: `Нужны корректные eventId (из list_events) и seats (целое число 1..${MAX_SEATS_PER_BOOKING}). Уточни недостающее у покупателя.`,
      };
    }

    if (!hasPriorAssistantMessage(ctx.messages)) {
      return {
        ok: false,
        actionRequired: 'ask_confirmation',
        instruction:
          'Платёж НЕ создан: сначала покажи покупателю название события, дату, число мест и итоговую сумму в рублях (из list_events) и дождись явного согласия в следующем сообщении.',
      };
    }

    const userTurnCount = ctx.messages.filter((m) => m.role === 'user').length;
    const requestKey = buildRequestKey(ctx.sessionId, userTurnCount, eventId, seats);

    try {
      const booking = await this.bookings.create({
        profileId: ctx.profile.id,
        eventId,
        seats,
        requestKey,
        ...(contact ? { contact } : {}),
      });
      ctx.touchedBookings.set(booking.id, booking);

      if (booking.status === 'needs_check') {
        return {
          ok: true,
          booking: compactBooking(booking),
          instruction:
            'Места зарезервированы, но ответ MCP ЮKassa задержался (статус needs_check). НЕ создавай новую бронь! Сообщи номер брони и предложи проверить статус через минуту.',
        };
      }

      return {
        ok: true,
        booking: compactBooking(booking),
        instruction: `Бронь и платёж созданы через MCP ЮKassa. Сообщи покупателю итог, срок резерва (${ctx.profile.payment.holdMinutes} мин) и ссылку paymentUrl.`,
      };
    } catch (error) {
      if (error instanceof ConflictException) {
        const records = await this.bookings.forProfile(ctx.profile.id);
        const summary = summarize(ctx.profile.events, records, ctx.now);
        const alternatives = ctx.profile.events
          .map((event, index) => ({
            id: event.id,
            title: event.title,
            startsAtLocal: formatLocalDate(event.startsAt),
            priceRub: rubFromKopecks(event.priceKopecks),
            seatsLeft: summary[index]?.seatsLeft ?? 0,
          }))
          .filter((item) => item.seatsLeft >= seats && item.id !== eventId);

        return {
          ok: false,
          reason: error.message,
          alternatives,
          instruction:
            'Мест недостаточно — резерв и платёж НЕ создавались. Сообщи точную причину и предложи альтернативы из alternatives (или меньшее число мест).',
        };
      }
      if (error instanceof NotFoundException) {
        return {
          ok: false,
          reason: error.message,
          instruction:
            'Событие с таким eventId не найдено в текущем профиле. Вызови list_events и используй точный id.',
        };
      }
      if (error instanceof BadGatewayException) {
        return {
          ok: false,
          reason: error.message,
          instruction:
            'MCP ЮKassa отклонил создание платежа, резерв снят. Объясни покупателю, что не удалось создать ссылку на оплату, и предложи попробовать снова.',
        };
      }
      throw error;
    }
  }

  private fallbackBookingId(ctx: ToolRunContext): string | null {
    if (ctx.knownBookingIds.length > 0) {
      return ctx.knownBookingIds[ctx.knownBookingIds.length - 1] ?? null;
    }
    const touched = [...ctx.touchedBookings.keys()];
    return touched.length > 0 ? (touched[touched.length - 1] ?? null) : null;
  }

  private async loadBookingByArgOrSession(
    args: Record<string, unknown>,
    ctx: ToolRunContext,
  ): Promise<BookingView | null> {
    const explicit = asString(args.bookingId);
    const fallback = this.fallbackBookingId(ctx);

    if (explicit && UUID_PATTERN.test(explicit)) {
      try {
        return await this.bookings.get(ctx.profile.id, explicit);
      } catch (error) {
        if (!(error instanceof NotFoundException)) throw error;
        // Модель могла передать paymentId вместо bookingId (оба — UUID).
        const byPayment = await this.prisma.booking.findFirst({
          where: { profileId: ctx.profile.id, paymentId: explicit },
          select: { id: true },
        });
        if (byPayment) {
          return this.bookings.get(ctx.profile.id, byPayment.id);
        }
        if (fallback && fallback !== explicit) {
          return this.bookings.get(ctx.profile.id, fallback);
        }
        throw error;
      }
    }

    if (!fallback) return null;
    return this.bookings.get(ctx.profile.id, fallback);
  }

  private async checkBooking(
    args: Record<string, unknown>,
    ctx: ToolRunContext,
  ): Promise<Record<string, unknown>> {
    try {
      const booking = await this.loadBookingByArgOrSession(args, ctx);
      if (!booking) {
        return {
          ok: false,
          instruction:
            'В этом диалоге пока нет сохранённой брони, и покупатель не назвал UUID. Попроси номер брони или уточни, хочет ли он оформить новую запись.',
        };
      }
      ctx.touchedBookings.set(booking.id, booking);

      const statusHints: Record<string, string> = {
        paid: 'Оплата подтверждена ЮKassa (succeeded). Поздравь покупателя и назови событие и число мест.',
        awaiting_payment:
          'Бронь ещё ждёт оплаты. Передай сохранённую ссылку paymentUrl. Новую бронь НЕ создавай.',
        needs_check:
          'Результат платежа ещё сверяется с ЮKassa. Места удерживаются, новую бронь НЕ создавай.',
        canceled: 'Бронь отменена, резерв мест снят.',
        expired:
          'Срок удержания брони истёк, места освобождены. При желании можно оформить новую запись.',
      };

      return {
        ok: true,
        booking: compactBooking(booking),
        instruction: statusHints[booking.status] ?? 'Сообщи актуальный статус брони покупателю.',
      };
    } catch (error) {
      if (error instanceof NotFoundException) {
        return {
          ok: false,
          reason: 'Бронь с таким ID не найдена в профиле',
          instruction:
            'Сообщи, что бронь не найдена для текущей площадки, и попроси проверить номер брони.',
        };
      }
      throw error;
    }
  }

  private async cancelBooking(
    args: Record<string, unknown>,
    ctx: ToolRunContext,
    confirmed: boolean,
  ): Promise<Record<string, unknown>> {
    let booking: BookingView | null;
    try {
      booking = await this.loadBookingByArgOrSession(args, ctx);
    } catch (error) {
      if (error instanceof NotFoundException) {
        return {
          ok: false,
          reason: 'Бронь не найдена в этом профиле',
          instruction: 'Сообщи, что бронь не найдена, и попроси проверить номер.',
        };
      }
      throw error;
    }
    if (!booking) {
      return {
        ok: false,
        instruction:
          'В текущем диалоге нет известной брони для отмены. Попроси покупателя указать номер брони (UUID).',
      };
    }

    if (booking.status === 'canceled' || booking.status === 'expired') {
      ctx.touchedBookings.set(booking.id, booking);
      return {
        ok: true,
        booking: compactBooking(booking),
        instruction: 'Эта бронь уже отменена или истекла, места уже свободны.',
      };
    }

    const event = ctx.profile.events.find((e) => e.id === booking.eventId);
    const hoursLeft = event
      ? Math.max(0, (Date.parse(event.startsAt) - ctx.now.getTime()) / 3_600_000)
      : 0;
    const { untilHoursBefore, percent } = ctx.profile.payment.refund;
    const eligible = hoursLeft >= untilHoursBefore && percent > 0;
    const refundRub = eligible
      ? Math.round((booking.amountKopecks * percent) / 100) / 100
      : 0;

    const refundPolicy = {
      hoursUntilEvent: Math.round(hoursLeft * 10) / 10,
      untilHoursBefore,
      percent: eligible ? percent : 0,
      estimatedRefundRub: refundRub,
      eligible,
    };

    if (!confirmed || !hasPriorAssistantMessage(ctx.messages)) {
      ctx.touchedBookings.set(booking.id, booking);
      return {
        ok: true,
        previewOnly: true,
        booking: compactBooking(booking),
        refundPolicy,
        instruction:
          booking.status === 'paid'
            ? `Бронь оплачена (${rubFromKopecks(booking.amountKopecks)} ₽). По правилу площадки расчётный возврат: ${refundRub} ₽ (${refundPolicy.percent}%). Сообщи условия покупателю, подчеркни, что возврат подтверждает администратор в /admin, и спроси явное подтверждение на оформление заявки.`
            : 'Бронь ещё не оплачена. Спроси у покупателя явное подтверждение, чтобы отменить бронь и снять резерв мест.',
      };
    }

    if (booking.status === 'awaiting_payment') {
      await this.prisma.booking.update({
        where: { id: booking.id },
        data: { status: 'canceled' },
      });
      const updated: BookingView = {
        ...booking,
        status: 'canceled',
        paymentUrl: null,
      };
      ctx.touchedBookings.set(updated.id, updated);
      return {
        ok: true,
        booking: compactBooking(updated),
        instruction: 'Неоплаченная бронь отменена, резерв мест снят.',
      };
    }

    // Оплаченная бронь (или needs_check): возврат денег автоматически не проводится —
    // фиксируем заявку, которую подтверждает администратор в /admin.
    const marker = eligible
      ? `succeeded · заявка на возврат ${refundRub} ₽ (${percent}%)`
      : 'succeeded · заявка на отмену (решение администратора)';
    await this.prisma.booking.update({
      where: { id: booking.id },
      data: { paymentStatus: marker },
    });
    const updated: BookingView = {
      ...booking,
      paymentStatus: marker,
    };
    ctx.touchedBookings.set(updated.id, updated);

    return {
      ok: true,
      refundRequestCreated: true,
      refundPolicy,
      booking: compactBooking(updated),
      instruction:
        'Заявка на возврат зафиксирована и отображается в /admin. Автоматический возврат через MCP не выполняется — сообщи покупателю, что администратор проверит и подтвердит возврат.',
    };
  }
}
