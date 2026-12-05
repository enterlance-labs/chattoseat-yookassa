import {
  BadGatewayException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { Profile, ProfileEvent } from '../profiles/profile';
import { ProfilesService } from '../profiles/profiles.service';
import {
  bookingStatusFor,
  buildDescription,
  McpPayment,
  parseAmount,
  safePaymentUrl,
} from '../yookassa/payment-mapping';
import { McpCallError, YooKassaMcpService } from '../yookassa/yookassa-mcp.service';
import { BookingRecord, BookingStatus, holdsSeats } from './booking-summary';
import type { CreateBookingDto } from './create-booking.dto';

const bookingSelect = {
  id: true,
  profileId: true,
  eventId: true,
  seats: true,
  amountKopecks: true,
  status: true,
  paymentId: true,
  paymentUrl: true,
  paymentStatus: true,
  holdUntil: true,
  createdAt: true,
  updatedAt: true,
} as const;

type Booking = BookingRecord & { profileId: string; updatedAt: Date };

// Окно поиска потерянного платежа вокруг создания брони и пауза перед тем,
// как считать, что платёж не создан: список платежей может отставать.
const RECONCILE_BEFORE_MS = 2 * 60_000;
const RECONCILE_AFTER_MS = 15 * 60_000;
const RECONCILE_GRACE_MS = 60_000;
const FINAL_STATUSES: BookingStatus[] = ['paid', 'canceled'];

export interface BookingView {
  id: string;
  profileId: string;
  eventId: string;
  eventTitle: string;
  seats: number;
  amountKopecks: number;
  status: BookingStatus;
  paymentId: string | null;
  paymentUrl: string | null;
  paymentStatus: string | null;
  holdUntil: Date | null;
  createdAt: Date;
  syncError?: string;
}

@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly profiles: ProfilesService,
    private readonly mcp: YooKassaMcpService,
  ) {}

  forProfile(profileId: string): Promise<Booking[]> {
    return this.prisma.booking.findMany({
      where: { profileId },
      orderBy: { createdAt: 'desc' },
      select: bookingSelect,
    });
  }

  view(profile: Profile, booking: Booking, syncError?: string): BookingView {
    const event = profile.events.find((item) => item.id === booking.eventId);
    return {
      id: booking.id,
      profileId: booking.profileId,
      eventId: booking.eventId,
      eventTitle: event?.title ?? booking.eventId,
      seats: booking.seats,
      amountKopecks: booking.amountKopecks,
      status: booking.status,
      paymentId: booking.paymentId,
      paymentUrl: booking.status === 'awaiting_payment' ? booking.paymentUrl : null,
      paymentStatus: booking.paymentStatus,
      holdUntil: booking.holdUntil,
      createdAt: booking.createdAt,
      ...(syncError ? { syncError } : {}),
    };
  }

  async create(input: CreateBookingDto): Promise<BookingView> {
    const profile = this.profiles.get(input.profileId);
    const event = profile.events.find((item) => item.id === input.eventId);
    if (!event) throw new NotFoundException(`Событие ${input.eventId} не найдено в профиле`);
    if (Date.parse(event.startsAt) <= Date.now())
      throw new ConflictException('Запись на это событие закрыта');

    const existing = await this.byRequestKey(profile.id, input.requestKey);
    if (existing) return this.replay(profile, existing, input);

    let booking: Booking;
    try {
      booking = await this.reserve(profile, event, input);
    } catch (error) {
      // Параллельный запрос с тем же номером успел первым.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const raced = await this.byRequestKey(profile.id, input.requestKey);
        if (raced) return this.replay(profile, raced, input);
      }
      throw error;
    }
    return this.view(profile, await this.createPayment(profile, event, booking));
  }

  async get(profileId: string, id: string): Promise<BookingView> {
    const profile = this.profiles.get(profileId);
    const booking = await this.prisma.booking.findFirst({
      where: { id, profileId: profile.id },
      select: bookingSelect,
    });
    if (!booking) throw new NotFoundException('Бронь не найдена');
    return this.sync(profile, booking);
  }

  // Обновляет статусы неоплаченных броней перед показом админки.
  async syncOpen(profile: Profile, bookings: Booking[]): Promise<Booking[]> {
    const open = bookings.filter((booking) => !FINAL_STATUSES.includes(booking.status));
    const synced = new Map<string, Booking>();
    await Promise.allSettled(
      open.slice(0, 25).map(async (booking) => {
        synced.set(booking.id, await this.syncRecord(profile, booking));
      }),
    );
    return bookings.map((booking) => synced.get(booking.id) ?? booking);
  }

  private byRequestKey(profileId: string, requestKey: string) {
    return this.prisma.booking.findUnique({
      where: { profileId_requestKey: { profileId, requestKey } },
      select: bookingSelect,
    });
  }

  private async replay(profile: Profile, booking: Booking, input: CreateBookingDto) {
    if (booking.eventId !== input.eventId || booking.seats !== input.seats)
      throw new ConflictException('Этот номер запроса уже использован для другой брони');
    return this.sync(profile, booking);
  }

  // Проверка мест и резерв — одна транзакция под advisory-блокировкой события,
  // поэтому два параллельных подтверждения не продадут одно место дважды.
  private reserve(profile: Profile, event: ProfileEvent, input: CreateBookingDto) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${profile.id}:${event.id}`}, 0))`;
      const now = new Date();
      const bookings = await tx.booking.findMany({
        where: { profileId: profile.id, eventId: event.id },
        select: bookingSelect,
      });
      const held = bookings
        .filter((booking) => holdsSeats(booking, now))
        .reduce((sum, booking) => sum + booking.seats, 0);
      const left = Math.max(0, event.capacity - held);
      if (input.seats > left)
        throw new ConflictException(
          left === 0
            ? 'Свободных мест не осталось'
            : `Недостаточно мест: свободно ${left}, запрошено ${input.seats}`,
        );
      return tx.booking.create({
        data: {
          profileId: profile.id,
          eventId: event.id,
          seats: input.seats,
          amountKopecks: event.priceKopecks * input.seats,
          requestKey: input.requestKey,
          contact: input.contact?.trim() || null,
          holdUntil: new Date(now.getTime() + profile.payment.holdMinutes * 60_000),
        },
        select: bookingSelect,
      });
    });
  }

  private async createPayment(
    profile: Profile,
    event: ProfileEvent,
    booking: Booking,
    onRejected: 'delete' | 'cancel' = 'delete',
  ) {
    const description = buildDescription(profile.payment.descriptionTemplate, {
      event: event.title,
      seats: booking.seats,
      bookingId: booking.id,
    });
    try {
      const payment = await this.mcp.createPayment(profile, {
        amountKopecks: booking.amountKopecks,
        description,
      });
      return await this.attach(booking, payment);
    } catch (error) {
      if (error instanceof McpCallError && error.outcome !== 'unknown') {
        // Платёж точно не создан. Новая бронь удаляется, и повтор с тем же
        // номером начнёт заново; бронь после сверки отменяется с объяснением.
        if (onRejected === 'cancel')
          return this.prisma.booking.update({
            where: { id: booking.id },
            data: { status: 'canceled' },
            select: bookingSelect,
          });
        await this.prisma.booking.delete({ where: { id: booking.id } });
        throw new BadGatewayException(`Не удалось создать платёж: ${error.message}`);
      }
      // Результат неизвестен: повторно create_payment не вызываем, места держим.
      this.logger.warn(`Booking ${booking.id}: payment result unknown`);
      return this.prisma.booking.update({
        where: { id: booking.id },
        data: { status: 'needs_check' },
        select: bookingSelect,
      });
    }
  }

  private attach(booking: Booking, payment: McpPayment) {
    const amountMatches =
      payment.amount.currency === 'RUB' && parseAmount(payment.amount.value) === booking.amountKopecks;
    if (!amountMatches)
      this.logger.error(`Booking ${booking.id}: payment ${payment.id} amount mismatch`);
    const url = safePaymentUrl(payment.confirmation_url, process.env.NODE_ENV !== 'production');
    return this.prisma.booking.update({
      where: { id: booking.id },
      data: {
        paymentId: payment.id,
        paymentUrl: url ?? booking.paymentUrl,
        paymentStatus: payment.status,
        status: amountMatches ? bookingStatusFor(payment.status, booking.status) : 'needs_check',
      },
      select: bookingSelect,
    });
  }

  private async sync(profile: Profile, booking: Booking): Promise<BookingView> {
    try {
      return this.view(profile, await this.syncRecord(profile, booking));
    } catch (error) {
      if (!(error instanceof McpCallError)) throw error;
      return this.view(profile, booking, error.message);
    }
  }

  private async syncRecord(profile: Profile, booking: Booking): Promise<Booking> {
    if (FINAL_STATUSES.includes(booking.status)) return booking;
    const now = Date.now();
    const stalled =
      booking.status === 'awaiting_payment' &&
      !booking.paymentId &&
      now - booking.updatedAt.getTime() > RECONCILE_GRACE_MS;
    if (booking.status === 'needs_check' || stalled) return this.reconcile(profile, booking);
    if (!booking.paymentId) return booking;

    const payment = await this.mcp.getPayment(profile, booking.paymentId);
    let status = bookingStatusFor(payment.status, booking.status);
    // Неоплаченный резерв истекает; оплата, пришедшая позже, всё равно засчитывается.
    if (status === 'awaiting_payment' && booking.holdUntil && booking.holdUntil.getTime() <= now)
      status = 'expired';
    if (status === booking.status && payment.status === booking.paymentStatus) return booking;
    return this.prisma.booking.update({
      where: { id: booking.id },
      data: { status, paymentStatus: payment.status },
      select: bookingSelect,
    });
  }

  // Ответ create_payment потерян: ищем платёж по ID брони в описании и только
  // если его нет после паузы, создаём новый.
  private async reconcile(profile: Profile, booking: Booking): Promise<Booking> {
    const found: McpPayment[] = [];
    let cursor: string | undefined;
    const seen = new Set<string>();
    do {
      const page = await this.mcp.listPayments(profile, {
        createdAtGte: new Date(booking.createdAt.getTime() - RECONCILE_BEFORE_MS),
        createdAtLte: new Date(booking.createdAt.getTime() + RECONCILE_AFTER_MS),
        cursor,
      });
      found.push(...page.items.filter((item) => item.description?.includes(booking.id)));
      cursor = page.next_cursor && !seen.has(page.next_cursor) ? page.next_cursor : undefined;
      if (cursor) seen.add(cursor);
    } while (cursor);

    if (found.length > 0) {
      const rank = (payment: McpPayment) =>
        payment.status === 'succeeded' ? 0 : payment.status === 'canceled' ? 2 : 1;
      const [best] = [...found].sort((a, b) => rank(a) - rank(b));
      if (found.length > 1)
        this.logger.warn(`Booking ${booking.id}: ${found.length} payments found, using ${best.id}`);
      return this.attach({ ...booking, status: 'awaiting_payment' }, best);
    }
    if (Date.now() - booking.updatedAt.getTime() < RECONCILE_GRACE_MS) return booking;

    const event = profile.events.find((item) => item.id === booking.eventId);
    if (!event) return booking;
    const claimed = await this.prisma.booking.updateMany({
      where: { id: booking.id, updatedAt: booking.updatedAt },
      data: { status: 'awaiting_payment' },
    });
    // Другой запрос уже взялся за эту бронь.
    if (claimed.count === 0) return booking;
    return this.createPayment(
      profile,
      event,
      { ...booking, status: 'awaiting_payment' },
      'cancel',
    );
  }
}
