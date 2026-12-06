import type { Profile } from '../profiles/profile';
import type {
  FinanceOrder,
  FinanceProfile,
  Invoice,
  LineItem,
  Refund,
} from './finance.types';

export interface FinanceState {
  version: 1;
  profiles: FinanceProfile[];
  orders: FinanceOrder[];
  invoices: Invoice[];
  refunds: Refund[];
  seededAt: string;
  updatedAt: string;
}

export function discountedCart(
  order: FinanceOrder,
  discountPercent: number,
): LineItem[] {
  const total = Math.floor(
    (order.amountKopecks * (100 - discountPercent)) / 100,
  );
  let allocated = 0;
  return order.items.map((item, index) => {
    const priceKopecks =
      index === order.items.length - 1
        ? total - allocated
        : Math.floor(
            (item.priceKopecks * item.quantity * (100 - discountPercent)) / 100,
          );
    allocated += priceKopecks;
    return {
      description:
        item.quantity > 1
          ? `${item.description} × ${item.quantity}`
          : item.description,
      quantity: 1,
      priceKopecks,
    };
  });
}

export function invoiceReminder(
  order: FinanceOrder,
  discountPercent: number,
  amountKopecks: number,
  ttlHours: number,
): string {
  const amount = new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: 'RUB',
    maximumFractionDigits: 2,
  }).format(amountKopecks / 100);
  return `Здравствуйте, ${order.customer.name.split(' ')[0]}! Оплата заказа №${order.number} «${order.description}» не завершилась. Мы сохранили вашу корзину${discountPercent ? ` и подготовили скидку ${discountPercent}%` : ''}. Итого ${amount}. Если покупка ещё актуальна, можно вернуться к оплате в течение ${ttlHours} ч. Если нужна помощь, ответьте на это сообщение.`;
}

const CUSTOMERS = [
  'Анна Смирнова',
  'Михаил Ким',
  'Елена Миронова',
  'Дмитрий Волков',
  'Мария Петрова',
  'Алексей Ли',
  'Полина Орлова',
  'Артём Соколов',
  'Ольга Белова',
  'Сергей Титов',
  'Софья Морозова',
  'Иван Громов',
  'Ксения Юдина',
  'Никита Павлов',
  'Виктория Чен',
  'Роман Егоров',
];

const TITLES: Record<string, string[]> = {
  dvizh: [
    'Худи «Тихий океан»',
    'Футболка DVIZH',
    'Рюкзак «Город»',
    'Шопер «Море»',
    'Свитшот «Владивосток»',
    'Кепка DVIZH',
    'Термокружка «Туман»',
    'Подарочный сертификат',
  ],
  studio: [
    'Дизайн интерфейсов · базовый курс',
    'Python с нуля',
    'Английский для работы',
    'Подписка на библиотеку курсов',
    'UX-исследования',
    'Аналитика данных',
    'Figma: от макета к прототипу',
    'Подарочный доступ к курсу',
  ],
};

export function seedFinance(profiles: Profile[], now: Date): FinanceState {
  const state: FinanceState = {
    version: 1,
    profiles: [],
    orders: [],
    invoices: [],
    refunds: [],
    seededAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
  const hoursAgo = (hours: number) =>
    new Date(now.getTime() - hours * 3_600_000).toISOString();
  for (const source of profiles) {
    const profile: FinanceProfile = {
      id: source.id,
      name: source.id === 'studio' ? 'Практика' : 'DVIZH STORE',
      kind: source.id === 'studio' ? 'Онлайн-школа' : 'Интернет-магазин',
      initials: source.id === 'studio' ? 'ПР' : 'DV',
      rules: {
        minAmountKopecks: 300_000,
        maxDiscountPercent: source.id === 'studio' ? 10 : 15,
        invoiceTtlHours: 24,
      },
    };
    state.profiles.push(profile);
    const titles = TITLES[source.id] ?? TITLES.dvizh;
    let sequence = 0;
    const add = (patch: Partial<FinanceOrder> = {}): FinanceOrder => {
      sequence++;
      const suffix = String(sequence).padStart(3, '0');
      const description =
        patch.description ?? titles[(sequence - 1) % titles.length];
      const amountKopecks =
        patch.amountKopecks ??
        ((sequence % 9) + 1) * 60_000 +
          (source.id === 'studio' ? 120_000 : 50_000);
      const row: FinanceOrder = {
        id: `${profile.id}-order-${suffix}`,
        number: `${source.id === 'studio' ? 'ПР' : 'DV'}-${1000 + sequence}`,
        profileId: profile.id,
        orderKey: `${profile.id}-cart-${suffix}`,
        customer: {
          name: CUSTOMERS[(sequence - 1) % CUSTOMERS.length],
          email: `${profile.id}-customer-${suffix}@example.test`,
        },
        description,
        items: [
          {
            description,
            quantity: sequence % 3 === 0 ? 2 : 1,
            priceKopecks:
              sequence % 3 === 0 ? amountKopecks / 2 : amountKopecks,
          },
        ],
        amountKopecks,
        createdAt: hoursAgo(2 + ((sequence * 11) % 166)),
        status: 'succeeded',
        method: (['bank_card', 'sbp', 'sberbank'] as const)[sequence % 3],
        paymentId: `demo_${profile.id}_${suffix}`,
        refundKopecks: 0,
        signal: 'none',
        evidence: '',
        source: 'demo',
        ...patch,
      };
      state.orders.push(row);
      return row;
    };
    const cloneAttempt = (
      original: FinanceOrder,
      patch: Partial<FinanceOrder>,
    ) =>
      add({
        orderKey: original.orderKey,
        customer: original.customer,
        items: structuredClone(original.items),
        amountKopecks: original.amountKopecks,
        ...patch,
      });
    const refund = (
      order: FinanceOrder,
      amountKopecks: number,
      reason: string,
    ) => {
      order.refundKopecks += amountKopecks;
      state.refunds.push({
        id: `seed-refund-${order.id}`,
        orderId: order.id,
        customerName: order.customer.name,
        amountKopecks,
        status: 'succeeded',
        createdAt: hoursAgo(4),
        reason,
        paymentId: order.paymentId,
        source: 'demo',
      });
    };
    const invoice = (
      order: FinanceOrder,
      status: Invoice['status'],
      discountPercent: number,
      ageHours: number,
    ): Invoice => {
      const cart = discountedCart(order, discountPercent);
      const amountKopecks = cart.reduce(
        (sum, item) => sum + item.priceKopecks * item.quantity,
        0,
      );
      const row: Invoice = {
        id: `seed-invoice-${order.id}`,
        profileId: profile.id,
        orderId: order.id,
        customerName: order.customer.name,
        amountKopecks,
        discountPercent,
        status,
        createdAt: hoursAgo(ageHours),
        expiresAt: new Date(
          now.getTime() +
            (profile.rules.invoiceTtlHours - ageHours) * 3_600_000,
        ).toISOString(),
        reminder: invoiceReminder(
          order,
          discountPercent,
          amountKopecks,
          profile.rules.invoiceTtlHours,
        ),
        cart,
        url: null,
        source: 'demo',
      };
      state.invoices.push(row);
      return row;
    };

    for (let index = 0; index < 60; index++) {
      add(
        index % 13 === 0
          ? {
              status: 'canceled',
              cancellationReason:
                index % 2 ? '3d_secure_failed' : 'insufficient_funds',
            }
          : index % 19 === 0
            ? { status: 'pending', createdAt: hoursAgo((index % 4) + 1) }
            : {},
      );
    }

    // Most recent completed night in Asia/Vladivostok, always in the past.
    const localNow = new Date(now.getTime() + 10 * 3_600_000);
    let nightStart =
      Date.UTC(
        localNow.getUTCFullYear(),
        localNow.getUTCMonth(),
        localNow.getUTCDate(),
      ) -
      10 * 3_600_000;
    if (nightStart + 5 * 3_600_000 > now.getTime())
      nightStart -= 24 * 3_600_000;
    [480_000, 620_000, 750_000, 980_000].forEach((amountKopecks, index) =>
      add({
        description: `${titles[index]} — ${source.id === 'studio' ? (index % 2 ? 'пакет с ментором' : 'полный доступ') : index % 2 ? 'подарочный набор' : 'комплект'}`,
        amountKopecks,
        createdAt: new Date(
          nightStart + (1 + index) * 3_600_000 + index * 6 * 60_000,
        ).toISOString(),
        status: 'canceled',
        cancellationReason:
          index % 2 ? '3d_secure_failed' : 'insufficient_funds',
        method: 'bank_card',
      }),
    );
    [420_000, 550_000, 830_000].forEach((amountKopecks, index) =>
      add({
        amountKopecks,
        status: 'canceled',
        cancellationReason: [
          'insufficient_funds',
          '3d_secure_failed',
          'payment_expired',
        ][index],
        createdAt: hoursAgo(5 + index),
      }),
    );

    for (let index = 0; index < 3; index++) {
      const canceled = add({
        status: 'canceled',
        cancellationReason:
          index % 2 ? '3d_secure_failed' : 'insufficient_funds',
        createdAt: hoursAgo(12 + index),
      });
      cloneAttempt(canceled, {
        status: 'succeeded',
        method: index % 2 ? 'sberbank' : 'sbp',
        description: `Повторная оплата: ${titles[index]} / ${canceled.number}`,
        createdAt: new Date(
          Date.parse(canceled.createdAt) + 7 * 60_000,
        ).toISOString(),
      });
    }

    for (let index = 0; index < 3; index++) {
      const original = add({
        amountKopecks: index === 1 ? 650_000 : 500_000,
        createdAt: hoursAgo(18 + index),
      });
      const duplicate = cloneAttempt(original, {
        status: 'succeeded',
        description: `Оплата заказа ${original.number}: ${original.description}`,
        createdAt: new Date(
          Date.parse(original.createdAt) + 2 * 60_000,
        ).toISOString(),
      });
      if (index === 1)
        refund(duplicate, 150_000, 'Частичный возврат повторного списания');
      if (index === 2)
        refund(
          duplicate,
          duplicate.amountKopecks,
          'Повторное списание полностью возвращено',
        );
    }

    for (let index = 0; index < 2; index++) {
      const canceled = add({
        amountKopecks: index ? 420_000 : 600_000,
        status: 'canceled',
        cancellationReason: 'insufficient_funds',
        createdAt: hoursAgo(28 + index),
      });
      const recovery = invoice(canceled, 'paid', 10, 20 + index);
      cloneAttempt(canceled, {
        id: `recovery-${recovery.id}`,
        description: `Восстановленная оплата: ${canceled.description}`,
        items: recovery.cart,
        amountKopecks: recovery.amountKopecks,
        createdAt: hoursAgo(18 + index),
        status: 'succeeded',
      });
    }
    const draftOrder = add({
      amountKopecks: 560_000,
      status: 'canceled',
      cancellationReason: '3d_secure_failed',
      createdAt: hoursAgo(8),
    });
    invoice(draftOrder, 'draft', 5, 2);
    const pendingOrder = add({
      amountKopecks: 780_000,
      status: 'canceled',
      cancellationReason: 'insufficient_funds',
      createdAt: hoursAgo(10),
    });
    invoice(pendingOrder, 'pending', 5, 3);
    const expiredOrder = add({
      amountKopecks: 390_000,
      status: 'canceled',
      cancellationReason: 'payment_expired',
      createdAt: hoursAgo(80),
    });
    invoice(expiredOrder, 'expired', 5, 50);
  }
  return state;
}
