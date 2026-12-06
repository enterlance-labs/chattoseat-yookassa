import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProfilesService } from '../profiles/profiles.service';
import { FinanceService } from './finance.service';
import { discountedCart } from './finance.seed';

describe('finance demo ledger actions', () => {
  let directory: string;
  let service: FinanceService;
  let now: Date;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'paypulse-finance-'));
    now = new Date('2026-12-06T04:30:00.000Z');
    service = new FinanceService(new ProfilesService(), {
      directory,
      now: () => now,
    });
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('seeds isolated rich current fixtures for both profiles and three recent night losses', async () => {
    const snapshot = await service.snapshot();
    expect(snapshot.profile.id).toBe('dvizh');
    expect(snapshot.profile.name).toBe('DVIZH STORE');
    expect(snapshot.profile.kind).toBe('Интернет-магазин');
    expect(snapshot.orders.length).toBeGreaterThanOrEqual(60);
    expect(snapshot.orders.length).toBeLessThanOrEqual(100);
    const nightLosses = snapshot.orders.filter((row) => {
      const localHour = (new Date(row.createdAt).getUTCHours() + 10) % 24;
      return (
        row.signal === 'lost' &&
        row.amountKopecks > 300_000 &&
        now.getTime() - Date.parse(row.createdAt) <= 48 * 3_600_000 &&
        localHour < 6
      );
    });
    expect(nightLosses.length).toBeGreaterThanOrEqual(3);
    expect(snapshot.audit.retryPaidCount).toBeGreaterThan(0);
    expect(snapshot.audit.duplicateCount).toBeGreaterThan(0);
    expect(snapshot.audit.recoveredKopecks).toBeGreaterThan(0);
    expect(snapshot.invoices.some((row) => row.status === 'draft')).toBe(true);
    expect(snapshot.invoices.some((row) => row.status === 'pending')).toBe(
      true,
    );
    const studio = await service.snapshot('studio');
    expect(studio.profile.name).toBe('Практика');
    expect(studio.profile.kind).toBe('Онлайн-школа');
    expect(studio.orders.length).toBeGreaterThanOrEqual(60);
    expect(studio.orders.every((row) => row.profileId === 'studio')).toBe(true);
    expect(snapshot.orders.every((row) => row.source === 'demo')).toBe(true);
  });

  it('rejects discounts above the profile ceiling and mixed-profile batches before creating drafts', async () => {
    const initial = await service.snapshot();
    const eligible = initial.orders.find(
      (row) =>
        row.signal === 'lost' &&
        row.amountKopecks >= initial.profile.rules.minAmountKopecks,
    )!;
    const studio = await service.snapshot('studio');
    await expect(
      service.act({
        intent: 'prepare_invoices',
        orderIds: [eligible.id],
        discountPercent: 51,
      }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.act({
        intent: 'prepare_invoices',
        orderIds: [eligible.id, studio.orders[0].id],
        discountPercent: 5,
      }),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.act({
        intent: 'prepare_invoices',
        orderIds: [eligible.id],
        discountPercent: '5',
      }),
    ).rejects.toThrow(BadRequestException);
    expect((await service.snapshot()).invoices).toHaveLength(
      initial.invoices.length,
    );
  });

  it('deduplicates concurrent drafts and confirmations, and counts ROI only after confirmed demo payment', async () => {
    const initial = await service.snapshot();
    const eligible = initial.orders.find(
      (row) =>
        row.signal === 'lost' &&
        row.amountKopecks >= initial.profile.rules.minAmountKopecks &&
        !initial.invoices.some((inv) => inv.orderId === row.id),
    )!;
    const [first, repeated] = await Promise.all([
      service.act({
        intent: 'prepare_invoices',
        orderIds: [eligible.id],
        discountPercent: 5,
      }),
      service.act({
        intent: 'prepare_invoices',
        orderIds: [eligible.id],
        discountPercent: 5,
      }),
    ]);
    const invoice = first.invoices.find((row) => row.orderId === eligible.id)!;
    expect(invoice.status).toBe('draft');
    expect(
      repeated.invoices.filter((row) => row.orderId === eligible.id),
    ).toHaveLength(1);
    expect(invoice.amountKopecks).toBe(
      Math.floor((eligible.amountKopecks * 95) / 100),
    );
    expect(
      invoice.cart.reduce(
        (sum, item) => sum + item.quantity * item.priceKopecks,
        0,
      ),
    ).toBe(invoice.amountKopecks);
    expect(first.audit.recoveredKopecks).toBe(initial.audit.recoveredKopecks);
    await expect(
      service.act({ intent: 'simulate_payment', invoiceId: invoice.id }),
    ).rejects.toThrow(ConflictException);
    const [confirmed, confirmedAgain] = await Promise.all([
      service.act({ intent: 'confirm_invoice', invoiceId: invoice.id }),
      service.act({ intent: 'confirm_invoice', invoiceId: invoice.id }),
    ]);
    expect(
      confirmed.invoices.find((row) => row.id === invoice.id)?.status,
    ).toBe('pending');
    expect(confirmedAgain.invoices.length).toBe(confirmed.invoices.length);
    expect(confirmed.audit.recoveredKopecks).toBe(
      initial.audit.recoveredKopecks,
    );
    const paid = await service.act({
      intent: 'simulate_payment',
      invoiceId: invoice.id,
    });
    const paidAgain = await service.act({
      intent: 'simulate_payment',
      invoiceId: invoice.id,
    });
    expect(paid.audit.recoveredKopecks).toBe(
      initial.audit.recoveredKopecks + invoice.amountKopecks,
    );
    expect(paid.orders).toHaveLength(initial.orders.length + 1);
    expect(paidAgain.orders).toHaveLength(paid.orders.length);
    expect(paidAgain.audit.recoveredKopecks).toBe(paid.audit.recoveredKopecks);
    const reloaded = new FinanceService(new ProfilesService(), {
      directory,
      now: () => now,
    });
    expect((await reloaded.snapshot()).audit.recoveredKopecks).toBe(
      paid.audit.recoveredKopecks,
    );
    expect(
      JSON.parse(
        await readFile(join(directory, 'finance-demo.v1.json'), 'utf8'),
      ).version,
    ).toBe(1);
  });

  it('rejects cross-profile invoice operations and stale draft confirmation after a rule change', async () => {
    const initial = await service.snapshot();
    const draft = initial.invoices.find((row) => row.status === 'draft')!;
    await expect(
      service.act({
        profileId: 'studio',
        intent: 'confirm_invoice',
        invoiceId: draft.id,
      }),
    ).rejects.toThrow(NotFoundException);
    await service.act({
      intent: 'update_rules',
      minAmountKopecks: 300_000,
      maxDiscountPercent: 0,
      invoiceTtlHours: 24,
    });
    await expect(
      service.act({ intent: 'confirm_invoice', invoiceId: draft.id }),
    ).rejects.toThrow(BadRequestException);
  });

  it('starts the current rule TTL at confirmation and never extends it on repeated pending or paid confirmation', async () => {
    const initial = await service.snapshot();
    const order = initial.orders.find(
      (row) =>
        row.signal === 'lost' &&
        row.amountKopecks >= initial.profile.rules.minAmountKopecks &&
        !initial.invoices.some((invoice) => invoice.orderId === row.id),
    )!;
    const prepared = await service.act({
      intent: 'prepare_invoices',
      orderIds: [order.id],
      discountPercent: 5,
    });
    const draft = prepared.invoices.find(
      (invoice) => invoice.orderId === order.id,
    )!;
    expect(draft.expiresAt).toBe('2026-12-07T04:30:00.000Z');

    now = new Date('2026-12-06T06:30:00.000Z');
    await service.act({
      intent: 'update_rules',
      minAmountKopecks: 300_000,
      maxDiscountPercent: 15,
      invoiceTtlHours: 48,
    });
    const confirmed = await service.act({
      intent: 'confirm_invoice',
      invoiceId: draft.id,
    });
    expect(
      confirmed.invoices.find((invoice) => invoice.id === draft.id),
    ).toMatchObject({
      status: 'pending',
      expiresAt: '2026-12-08T06:30:00.000Z',
    });
    expect(
      confirmed.invoices.find((invoice) => invoice.id === draft.id)?.reminder,
    ).toContain('48 ч.');

    now = new Date('2026-12-06T12:30:00.000Z');
    const repeated = await service.act({
      intent: 'confirm_invoice',
      invoiceId: draft.id,
    });
    expect(
      repeated.invoices.find((invoice) => invoice.id === draft.id)?.expiresAt,
    ).toBe('2026-12-08T06:30:00.000Z');
    await service.act({ intent: 'simulate_payment', invoiceId: draft.id });
    now = new Date('2026-12-06T14:30:00.000Z');
    const paidAgain = await service.act({
      intent: 'confirm_invoice',
      invoiceId: draft.id,
    });
    expect(
      paidAgain.invoices.find((invoice) => invoice.id === draft.id),
    ).toMatchObject({ status: 'paid', expiresAt: '2026-12-08T06:30:00.000Z' });
  });

  it('refunds only the remaining duplicate charge, idempotently and without crossing profiles', async () => {
    const initial = await service.snapshot();
    const duplicate = initial.orders.find(
      (row) => row.signal === 'duplicate' && row.refundKopecks > 0,
    )!;
    await expect(
      service.act({
        profileId: 'studio',
        intent: 'approve_refund',
        orderId: duplicate.id,
      }),
    ).rejects.toThrow(NotFoundException);
    const refunded = await service.act({
      intent: 'approve_refund',
      orderId: duplicate.id,
    });
    const again = await service.act({
      intent: 'approve_refund',
      orderId: duplicate.id,
    });
    expect(refunded.orders.find((row) => row.id === duplicate.id)?.signal).toBe(
      'refunded',
    );
    expect(refunded.audit.duplicateKopecks).toBe(
      initial.audit.duplicateKopecks -
        (duplicate.amountKopecks - duplicate.refundKopecks),
    );
    expect(again.refunds).toHaveLength(refunded.refunds.length);
    expect(
      refunded.refunds.find((row) => row.id === `refund-${duplicate.id}`)
        ?.amountKopecks,
    ).toBe(duplicate.amountKopecks - duplicate.refundKopecks);
    const regular = initial.orders.find(
      (row) => row.status === 'succeeded' && row.signal === 'none',
    )!;
    await expect(
      service.act({ intent: 'approve_refund', orderId: regular.id }),
    ).rejects.toThrow(ConflictException);
  });

  it('expires unpaid invoices and rejects malformed actions rather than coercing money values', async () => {
    const initial = await service.snapshot();
    const draft = initial.invoices.find((row) => row.status === 'draft')!;
    now = new Date(now.getTime() + 169 * 3_600_000);
    await expect(
      service.act({ intent: 'confirm_invoice', invoiceId: draft.id }),
    ).rejects.toThrow(ConflictException);
    expect(
      (await service.snapshot()).invoices.find((row) => row.id === draft.id)
        ?.status,
    ).toBe('expired');
    await expect(
      service.act({
        intent: 'update_rules',
        minAmountKopecks: 2.5,
        maxDiscountPercent: 5,
        invoiceTtlHours: 24,
      }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.act({ intent: 'create_payment', amountKopecks: 100 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('allocates a discount across multi-item carts with exact integer kopeck totals', async () => {
    const snapshot = await service.snapshot();
    const cart = discountedCart(
      {
        ...snapshot.orders[0],
        amountKopecks: 3007,
        items: [
          { description: 'Позиция А', quantity: 2, priceKopecks: 1001 },
          { description: 'Позиция Б', quantity: 1, priceKopecks: 1005 },
        ],
      },
      7,
    );
    expect(cart).toEqual([
      { description: 'Позиция А × 2', quantity: 1, priceKopecks: 1861 },
      { description: 'Позиция Б', quantity: 1, priceKopecks: 935 },
    ]);
  });

  it('preserves a damaged persistent ledger and returns an explicit error instead of silently reseeding', async () => {
    const file = join(directory, 'finance-demo.v1.json');
    await writeFile(file, '{damaged ledger');
    await expect(service.snapshot()).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(await readFile(file, 'utf8')).toBe('{damaged ledger');
  });
});
