import { auditFinance } from './finance-audit';
import type { FinanceOrder, Invoice } from './finance.types';

function order(overrides: Partial<FinanceOrder>): FinanceOrder {
  return {
    id: 'one',
    number: '101',
    profileId: 'dvizh',
    orderKey: 'cart-one',
    customer: { name: 'Анна', email: 'anna@example.test' },
    description: 'Мастер-класс',
    items: [
      { description: 'Мастер-класс', quantity: 1, priceKopecks: 500_000 },
    ],
    amountKopecks: 500_000,
    createdAt: '2026-12-05T14:00:00.000Z',
    status: 'succeeded',
    method: 'bank_card',
    paymentId: 'payment-one',
    refundKopecks: 0,
    signal: 'none',
    evidence: '',
    source: 'demo',
    ...overrides,
  };
}

describe('finance evidence and totals', () => {
  it('excludes a later successful retry despite changed wording and payment method', () => {
    const result = auditFinance(
      [
        order({
          id: 'failed',
          status: 'canceled',
          cancellationReason: 'insufficient_funds',
        }),
        order({
          id: 'paid',
          createdAt: '2026-12-05T14:10:00.000Z',
          method: 'sbp',
          description: 'МК — повторная оплата',
        }),
        order({ id: 'other', orderKey: 'different-cart', status: 'canceled' }),
      ],
      [],
    );
    expect(result.audit.lostKopecks).toBe(500_000);
    expect(result.audit.lostCount).toBe(1);
    expect(result.audit.retryPaidCount).toBe(1);
    expect(result.orders.find((row) => row.id === 'failed')).toMatchObject({
      signal: 'retry_paid',
    });
    expect(result.orders.find((row) => row.id === 'other')).toMatchObject({
      signal: 'lost',
    });
  });

  it('counts only the latest canceled attempt of an unpaid logical order as a loss', () => {
    const result = auditFinance(
      [
        order({ id: 'failed-first', status: 'canceled' }),
        order({
          id: 'failed-last',
          status: 'canceled',
          createdAt: '2026-12-05T14:10:00.000Z',
        }),
      ],
      [],
    );
    expect(result.audit.lostKopecks).toBe(500_000);
    expect(result.audit.canceledCount).toBe(2);
    expect(result.orders.find((row) => row.id === 'failed-first')?.signal).toBe(
      'none',
    );
    expect(result.orders.find((row) => row.id === 'failed-last')?.signal).toBe(
      'lost',
    );
  });

  it('excludes fully refunded successes and counts only the unpaid refund remainder on a duplicate', () => {
    const result = auditFinance(
      [
        order({ id: 'original' }),
        order({
          id: 'refunded',
          createdAt: '2026-12-05T14:01:00.000Z',
          refundKopecks: 500_000,
        }),
        order({
          id: 'partial',
          createdAt: '2026-12-05T14:02:00.000Z',
          refundKopecks: 200_000,
        }),
      ],
      [],
    );
    expect(result.audit.duplicateKopecks).toBe(300_000);
    expect(result.audit.duplicateCount).toBe(1);
    expect(result.audit.refundedKopecks).toBe(700_000);
    expect(result.audit.successfulKopecks).toBe(800_000);
    expect(result.orders.find((row) => row.id === 'refunded')?.signal).toBe(
      'refunded',
    );
    expect(result.orders.find((row) => row.id === 'partial')?.signal).toBe(
      'duplicate',
    );
  });

  it('does not count a refunded original and its single remaining payment as a duplicate', () => {
    const result = auditFinance(
      [
        order({ id: 'original', refundKopecks: 500_000 }),
        order({ id: 'remaining', createdAt: '2026-12-05T14:01:00.000Z' }),
      ],
      [],
    );
    expect(result.audit.duplicateKopecks).toBe(0);
    expect(result.audit.duplicateCount).toBe(0);
  });

  it('counts recovery only for paid invoices with an actual linked successful recovery payment', () => {
    const invoice: Invoice = {
      id: 'invoice-one',
      profileId: 'dvizh',
      orderId: 'failed',
      customerName: 'Анна',
      amountKopecks: 450_000,
      discountPercent: 10,
      status: 'pending',
      createdAt: '2026-12-05T15:00:00.000Z',
      expiresAt: '2026-12-06T15:00:00.000Z',
      reminder: 'Черновик',
      cart: [
        { description: 'Мастер-класс', quantity: 1, priceKopecks: 450_000 },
      ],
      url: null,
      source: 'demo',
    };
    const orders = [order({ id: 'failed', status: 'canceled' })];
    expect(auditFinance(orders, [invoice]).audit.recoveredKopecks).toBe(0);
    expect(
      auditFinance(orders, [{ ...invoice, status: 'paid' }]).audit
        .recoveredKopecks,
    ).toBe(0);
    const result = auditFinance(
      [
        ...orders,
        order({
          id: 'recovery-invoice-one',
          amountKopecks: 450_000,
          createdAt: '2026-12-05T15:10:00.000Z',
        }),
      ],
      [{ ...invoice, status: 'paid' }],
    );
    expect(result.audit.recoveredKopecks).toBe(450_000);
    expect(result.audit.lostKopecks).toBe(0);
    expect(result.audit.retryPaidCount).toBe(0);
    expect(result.orders.every((row) => row.signal === 'recovered')).toBe(true);
  });
});
