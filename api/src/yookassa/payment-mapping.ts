import type { BookingStatus } from '../bookings/booking-summary';

export interface McpPayment {
  id: string;
  status: string;
  amount: { value: string; currency: string };
  confirmation_url?: string;
  description?: string;
  created_at?: string;
}

const DESCRIPTION_LIMIT = 128;

export function formatAmount(kopecks: number): string {
  if (!Number.isInteger(kopecks) || kopecks <= 0)
    throw new Error('Сумма должна быть положительным целым числом копеек');
  return `${Math.floor(kopecks / 100)}.${String(kopecks % 100).padStart(2, '0')}`;
}

export function parseAmount(value: string): number | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '0').padEnd(2, '0'));
}

// ID брони обязан остаться в описании целиком: по нему сверка находит платёж,
// если ответ create_payment потерялся. Укорачиваем только название события.
export function buildDescription(
  template: string,
  values: { event: string; seats: number; bookingId: string },
): string {
  const render = (event: string) =>
    template
      .replaceAll('{event}', event)
      .replaceAll('{seats}', String(values.seats))
      .replaceAll('{bookingId}', values.bookingId);
  const full = render(values.event);
  if (full.length <= DESCRIPTION_LIMIT) return full;
  const overflow = full.length - DESCRIPTION_LIMIT;
  const event = values.event.slice(0, Math.max(0, values.event.length - overflow - 1));
  const short = render(`${event}…`);
  if (short.length > DESCRIPTION_LIMIT || !short.includes(values.bookingId))
    throw new Error('Шаблон описания платежа длиннее 128 символов');
  return short;
}

export function bookingStatusFor(
  paymentStatus: string,
  current: BookingStatus,
): BookingStatus {
  if (paymentStatus === 'succeeded') return 'paid';
  if (paymentStatus === 'canceled') return 'canceled';
  return current === 'needs_check' ? 'awaiting_payment' : current;
}

// Ссылку на оплату получает покупатель, поэтому принимаем только https без
// учётных данных. http разрешён для локального фейкового MCP-сервера.
export function safePaymentUrl(value: unknown, allowLocalHttp: boolean): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.username || url.password) return null;
    if (url.protocol === 'https:') return url.href;
    if (allowLocalHttp && url.protocol === 'http:' && url.hostname === 'localhost')
      return url.href;
    return null;
  } catch {
    return null;
  }
}

export function isPayment(value: unknown): value is McpPayment {
  if (typeof value !== 'object' || value === null) return false;
  const payment = value as Partial<McpPayment>;
  return (
    typeof payment.id === 'string' &&
    typeof payment.status === 'string' &&
    typeof payment.amount?.value === 'string' &&
    typeof payment.amount?.currency === 'string'
  );
}
