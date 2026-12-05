import { ConflictException, NotFoundException } from '@nestjs/common';
import type { BookingsService, BookingView } from '../bookings/bookings.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { Profile } from '../profiles/profile';
import type { ProfilesService } from '../profiles/profiles.service';

jest.mock('../bookings/bookings.service', () => ({ BookingsService: class {} }));
jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));

import { buildChatTools, ChatToolsService, type ToolRunContext } from './chat-tools.service';

const profile: Profile = {
  id: 'dvizh',
  brand: {
    name: 'DVIZH VDK',
    tagline: 'События во Владивостоке',
    logoUrl: '/brands/dvizh.svg',
    theme: { primary: '#077dd3', displayFont: 'unbounded', radius: '0.625rem' },
  },
  payment: {
    mcpTokenEnv: 'YOOKASSA_MCP_TOKEN_DVIZH',
    gatewayId: null,
    descriptionTemplate: 'DVIZH VDK: {event}, мест {seats}, бронь {bookingId}',
    holdMinutes: 30,
    refund: { untilHoursBefore: 48, percent: 100 },
  },
  events: [
    {
      id: 'dvizh-kvartirnik',
      title: 'Камерный квартирник',
      startsAt: '2026-12-18T20:00:00+10:00',
      venue: 'Центр',
      summary: 'Акустика',
      priceKopecks: 90000,
      capacity: 3,
    },
    {
      id: 'dvizh-quiz',
      title: 'Новогодний квиз',
      startsAt: '2026-12-19T19:00:00+10:00',
      venue: 'Бар',
      summary: 'Квиз',
      priceKopecks: 70000,
      capacity: 60,
    },
  ],
};

function makeContext(overrides: Partial<ToolRunContext> = {}): ToolRunContext {
  return {
    profile,
    sessionId: 'session_12345678',
    messages: [
      { role: 'user', content: 'Хочу на квартирник 2 места' },
      { role: 'assistant', content: 'Камерный квартирник, 2 места = 1800 ₽. Бронируем?' },
      { role: 'user', content: 'Да, бронируй' },
    ],
    knownBookingIds: [],
    touchedBookings: new Map(),
    trace: [],
    now: new Date('2026-12-05T10:00:00Z'),
    ...overrides,
  };
}

describe('ChatToolsService', () => {
  it('restricts create_booking eventId schema to exact profile event IDs via enum', () => {
    const tools = buildChatTools(profile);
    const createTool = tools.find((t) => t.name === 'create_booking');
    expect(createTool?.parameters.properties?.eventId?.enum).toEqual([
      'dvizh-kvartirnik',
      'dvizh-quiz',
    ]);
  });

  it('blocks create_booking on first turn before assistant showed summary', async () => {
    const create = jest.fn();
    const service = new ChatToolsService(
      {} as ProfilesService,
      { create, forProfile: jest.fn().mockResolvedValue([]) } as unknown as BookingsService,
      {} as PrismaService,
    );
    const ctx = makeContext({
      messages: [{ role: 'user', content: 'Сразу забронируй 2 места на квартирник' }],
    });

    const result = await service.execute(
      {
        name: 'create_booking',
        args: { eventId: 'dvizh-kvartirnik', seats: 2 },
      },
      ctx,
    );

    expect(result.ok).toBe(false);
    expect(result.actionRequired).toBe('ask_confirmation');
    expect(create).not.toHaveBeenCalled();
  });

  it('creates booking via BookingsService with deterministic requestKey after confirmation', async () => {
    const booking: BookingView = {
      id: '11111111-1111-4111-8111-111111111111',
      profileId: 'dvizh',
      eventId: 'dvizh-kvartirnik',
      eventTitle: 'Камерный квартирник',
      seats: 2,
      amountKopecks: 180000,
      status: 'awaiting_payment',
      paymentId: 'pay_1',
      paymentUrl: 'https://yoomoney.ru/checkout/pay_1',
      paymentStatus: 'pending',
      holdUntil: new Date('2026-12-05T10:30:00Z'),
      createdAt: new Date('2026-12-05T10:00:00Z'),
    };
    const create = jest.fn().mockResolvedValue(booking);
    const service = new ChatToolsService(
      {} as ProfilesService,
      { create } as unknown as BookingsService,
      {} as PrismaService,
    );
    const ctx = makeContext();

    const first = await service.execute(
      { name: 'create_booking', args: { eventId: 'dvizh-kvartirnik', seats: 2 } },
      ctx,
    );
    const second = await service.execute(
      { name: 'create_booking', args: { eventId: 'dvizh-kvartirnik', seats: 2 } },
      ctx,
    );

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0][0].requestKey).toBe(create.mock.calls[1][0].requestKey);
    expect(ctx.touchedBookings.has(booking.id)).toBe(true);
  });

  it('returns alternatives when seats are not enough', async () => {
    const create = jest
      .fn()
      .mockRejectedValue(new ConflictException('Недостаточно мест: свободно 3, запрошено 4'));
    const service = new ChatToolsService(
      {} as ProfilesService,
      { create, forProfile: jest.fn().mockResolvedValue([]) } as unknown as BookingsService,
      {} as PrismaService,
    );
    const ctx = makeContext();

    const result = await service.execute(
      { name: 'create_booking', args: { eventId: 'dvizh-kvartirnik', seats: 4 } },
      ctx,
    );

    expect(result.ok).toBe(false);
    expect(Array.isArray(result.alternatives)).toBe(true);
    expect((result.alternatives as { id: string }[]).map((a) => a.id)).toEqual(['dvizh-quiz']);
  });

  it('previews cancellation without mutating DB and creates refund request on confirm', async () => {
    const paidBooking: BookingView = {
      id: '22222222-2222-4222-8222-222222222222',
      profileId: 'dvizh',
      eventId: 'dvizh-kvartirnik',
      eventTitle: 'Камерный квартирник',
      seats: 2,
      amountKopecks: 180000,
      status: 'paid',
      paymentId: 'pay_2',
      paymentUrl: null,
      paymentStatus: 'succeeded',
      holdUntil: null,
      createdAt: new Date('2026-12-05T10:00:00Z'),
    };
    const update = jest.fn().mockResolvedValue({});
    const service = new ChatToolsService(
      {} as ProfilesService,
      { get: jest.fn().mockResolvedValue(paidBooking) } as unknown as BookingsService,
      { booking: { update } } as unknown as PrismaService,
    );
    const ctx = makeContext({ knownBookingIds: [paidBooking.id] });

    const preview = await service.execute(
      { name: 'preview_booking_cancellation', args: {} },
      ctx,
    );
    expect(preview.ok).toBe(true);
    expect(preview.previewOnly).toBe(true);
    expect(update).not.toHaveBeenCalled();

    const confirmed = await service.execute(
      { name: 'confirm_booking_cancellation', args: {} },
      ctx,
    );
    expect(confirmed.ok).toBe(true);
    expect(confirmed.refundRequestCreated).toBe(true);
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: paidBooking.id },
        data: { paymentStatus: expect.stringContaining('заявка на возврат') },
      }),
    );
  });

  it('recovers when model passes paymentId instead of bookingId to check_booking_payment', async () => {
    const bookingId = '33333333-3333-4333-8333-333333333333';
    const paymentId = '44444444-4444-4444-8444-444444444444';
    const view: BookingView = {
      id: bookingId,
      profileId: 'dvizh',
      eventId: 'dvizh-kvartirnik',
      eventTitle: 'Камерный квартирник',
      seats: 3,
      amountKopecks: 270000,
      status: 'paid',
      paymentId,
      paymentUrl: null,
      paymentStatus: 'succeeded',
      holdUntil: null,
      createdAt: new Date('2026-12-05T10:00:00Z'),
    };
    const get = jest.fn().mockImplementation((_p: string, id: string) => {
      if (id === bookingId) return Promise.resolve(view);
      return Promise.reject(new NotFoundException('Бронь не найдена'));
    });
    const findFirst = jest.fn().mockResolvedValue({ id: bookingId });
    const service = new ChatToolsService(
      {} as ProfilesService,
      { get } as unknown as BookingsService,
      { booking: { findFirst } } as unknown as PrismaService,
    );
    const ctx = makeContext({ knownBookingIds: [bookingId] });

    const result = await service.execute(
      { name: 'check_booking_payment', args: { bookingId: paymentId } },
      ctx,
    );

    expect(result.ok).toBe(true);
    expect(findFirst).toHaveBeenCalledWith({
      where: { profileId: 'dvizh', paymentId },
      select: { id: true },
    });
    expect((result.booking as { status: string }).status).toBe('paid');
  });
});
