import {
  bookingStatusFor,
  buildDescription,
  formatAmount,
  parseAmount,
  safePaymentUrl,
} from './payment-mapping';

const bookingId = '3f2b6f0e-7a51-4c1e-9a0b-2d4f8c9e1a77';

describe('amounts', () => {
  it('formats kopecks without floating point', () => {
    expect(formatAmount(180000)).toBe('1800.00');
    expect(formatAmount(50005)).toBe('500.05');
    expect(() => formatAmount(0)).toThrow();
  });

  it('parses MCP amounts back to kopecks', () => {
    expect(parseAmount('1800.00')).toBe(180000);
    expect(parseAmount('500.5')).toBe(50050);
    expect(parseAmount('12,00')).toBeNull();
  });
});

describe('buildDescription', () => {
  it('fills the template', () => {
    expect(
      buildDescription('DVIZH: {event}, мест {seats}, бронь {bookingId}', {
        event: 'Закат',
        seats: 2,
        bookingId,
      }),
    ).toBe(`DVIZH: Закат, мест 2, бронь ${bookingId}`);
  });

  it('shortens the event title but keeps the booking id within 128 chars', () => {
    const description = buildDescription('{event} {bookingId}', {
      event: 'Очень длинное название '.repeat(10),
      seats: 1,
      bookingId,
    });
    expect(description.length).toBeLessThanOrEqual(128);
    expect(description).toContain(bookingId);
    expect(description).toContain('…');
  });
});

describe('bookingStatusFor', () => {
  it('maps YooKassa payment statuses', () => {
    expect(bookingStatusFor('succeeded', 'awaiting_payment')).toBe('paid');
    expect(bookingStatusFor('canceled', 'awaiting_payment')).toBe('canceled');
    expect(bookingStatusFor('pending', 'needs_check')).toBe('awaiting_payment');
    expect(bookingStatusFor('pending', 'expired')).toBe('expired');
  });
});

describe('safePaymentUrl', () => {
  it('accepts only https links without credentials', () => {
    expect(safePaymentUrl('https://yoomoney.ru/checkout/payments/v2/contract?orderId=1', false)).toContain('https://');
    expect(safePaymentUrl('http://evil.example/pay', true)).toBeNull();
    expect(safePaymentUrl('https://user:pass@yoomoney.ru/', false)).toBeNull();
    expect(safePaymentUrl('javascript:alert(1)', true)).toBeNull();
  });

  it('allows the local fake MCP only outside production', () => {
    expect(safePaymentUrl('http://localhost:3999/pay/1', true)).toBe('http://localhost:3999/pay/1');
    expect(safePaymentUrl('http://localhost:3999/pay/1', false)).toBeNull();
  });
});
