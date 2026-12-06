import type { FinanceAudit, FinanceOrder, Invoice } from './finance.types';

function logicalKey(order: FinanceOrder): string {
  return `${order.profileId}|${order.orderKey}|${order.customer.email.toLowerCase()}`;
}

export function auditFinance(
  input: FinanceOrder[],
  invoices: Invoice[],
): { orders: FinanceOrder[]; audit: FinanceAudit } {
  const orders = structuredClone(input);
  const groups = new Map<string, FinanceOrder[]>();
  const audit: FinanceAudit = {
    successfulKopecks: 0,
    lostKopecks: 0,
    duplicateKopecks: 0,
    recoveredKopecks: 0,
    canceledCount: 0,
    lostCount: 0,
    duplicateCount: 0,
    retryPaidCount: 0,
    refundedKopecks: 0,
    conversion: 0,
    totalCount: orders.length,
  };
  for (const order of orders) {
    order.signal = 'none';
    order.evidence =
      order.status === 'pending'
        ? 'Платёж ожидает оплаты. Успех не подтверждён; в выручке не учитывается.'
        : 'Признаков потери или повторного списания не найдено.';
    const key = logicalKey(order);
    groups.set(key, [...(groups.get(key) ?? []), order]);
    if (order.status === 'succeeded') {
      audit.successfulKopecks += order.amountKopecks - order.refundKopecks;
      audit.refundedKopecks += order.refundKopecks;
    }
    if (order.status === 'canceled') audit.canceledCount++;
  }

  for (const group of groups.values()) {
    group.sort(
      (a, b) =>
        a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
    );
    const canceled = group.filter((row) => row.status === 'canceled');
    const succeeded = group.filter((row) => row.status === 'succeeded');
    const recoveries = invoices.flatMap((invoice) => {
      const original = canceled.find((row) => row.id === invoice.orderId);
      const payment = succeeded.find(
        (row) => row.id === `recovery-${invoice.id}`,
      );
      if (
        invoice.status !== 'paid' ||
        !original ||
        !payment ||
        invoice.profileId !== original.profileId ||
        payment.amountKopecks !== invoice.amountKopecks
      )
        return [];
      return [{ invoice, payment }];
    });

    if (recoveries.length > 0) {
      for (const { invoice, payment } of recoveries) {
        audit.recoveredKopecks += payment.amountKopecks - payment.refundKopecks;
        payment.signal =
          payment.refundKopecks === payment.amountKopecks
            ? 'refunded'
            : 'recovered';
        payment.evidence = `Счёт ${invoice.id} подтверждён человеком и оплачен. Возвращено в выручку ${payment.amountKopecks - payment.refundKopecks} коп.`;
      }
      for (const row of canceled) {
        row.signal = 'recovered';
        row.evidence = `Покупка ${row.orderKey} восстановлена: подтверждённый счёт ${recoveries[0].invoice.id} оплачен. Исходная отмена не считается потерей.`;
      }
    } else if (succeeded.length > 0 && canceled.length > 0) {
      audit.retryPaidCount++;
      for (const row of canceled) {
        const payment =
          succeeded.find((paid) => paid.createdAt >= row.createdAt) ??
          succeeded[0];
        row.signal = 'retry_paid';
        row.evidence = `У той же покупки ${row.orderKey} и клиента есть успешный платёж ${payment.paymentId} (${payment.method}). Изменение описания и способа оплаты не создаёт новую потерю.`;
      }
      succeeded[0].signal = 'retry_paid';
      succeeded[0].evidence = `Успешная оплата покупки ${succeeded[0].orderKey} после отменённой попытки ${canceled[0].paymentId}.`;
    } else if (canceled.length > 0) {
      const latest = canceled[canceled.length - 1];
      latest.signal = 'lost';
      latest.evidence = `Платёж ${latest.paymentId} отменён (${latest.cancellationReason ?? 'причина не указана'}). У покупки ${latest.orderKey} нет успешной оплаты. ${canceled.length > 1 ? `Из ${canceled.length} попыток учтена только последняя.` : 'Сумма учтена один раз.'}`;
      audit.lostCount++;
      audit.lostKopecks += latest.amountKopecks;
      for (const earlier of canceled.slice(0, -1)) {
        earlier.evidence = `Ранняя отменённая попытка покупки ${earlier.orderKey}. Потеря учитывается по последней попытке ${latest.paymentId}.`;
      }
    }

    const activeByAmount = new Map<number, FinanceOrder[]>();
    for (const payment of succeeded) {
      if (payment.refundKopecks === payment.amountKopecks) {
        payment.signal = 'refunded';
        payment.evidence = `Платёж ${payment.paymentId} полностью возвращён. Повторным списанием не считается.`;
        continue;
      }
      const sameAmount = activeByAmount.get(payment.amountKopecks) ?? [];
      activeByAmount.set(payment.amountKopecks, [...sameAmount, payment]);
      if (payment.refundKopecks > 0 && payment.signal !== 'recovered') {
        payment.signal = 'refunded';
        payment.evidence = `Из платежа ${payment.paymentId} возвращено ${payment.refundKopecks} коп.; остаток ${payment.amountKopecks - payment.refundKopecks} коп.`;
      }
    }
    for (const payments of activeByAmount.values()) {
      const original = payments[0];
      for (const duplicate of payments.slice(1)) {
        duplicate.signal = 'duplicate';
        const remaining = duplicate.amountKopecks - duplicate.refundKopecks;
        duplicate.evidence = `Одна покупка ${duplicate.orderKey}, клиент и сумма. Платежи ${original.paymentId} и ${duplicate.paymentId} успешны. ${duplicate.refundKopecks ? `Частично возвращено ${duplicate.refundKopecks} коп.; ` : ''}К возврату осталось ${remaining} коп.`;
        audit.duplicateCount++;
        audit.duplicateKopecks += remaining;
      }
    }
  }
  audit.conversion = orders.length
    ? Math.round(
        (orders.filter((row) => row.status === 'succeeded').length /
          orders.length) *
          1000,
      ) / 10
    : 0;
  return { orders, audit };
}
