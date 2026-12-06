import type { FinanceOrder } from "./finance.types";
export const money = (kopecks: number) =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: kopecks % 100 ? 2 : 0,
  }).format(kopecks / 100);
export const localDate = (iso: string, full = false) =>
  new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "short",
    ...(full ? { hour: "2-digit", minute: "2-digit" } : {}),
    timeZone: "Asia/Vladivostok",
  }).format(new Date(iso));
export const methodLabels = {
  bank_card: "Банковская карта",
  sbp: "СБП",
  sberbank: "SberPay",
};
export const statusLabels = {
  succeeded: "Оплачен",
  canceled: "Отменён",
  pending: "Ожидает оплаты",
};
export const signalLabels = {
  lost: "Потерянная оплата",
  duplicate: "Возможный дубль",
  recovered: "Выручка возвращена",
  retry_paid: "Оплачен повторно",
  refunded: "Возврат проведён",
  none: "Без замечаний",
};
export const invoiceLabels = {
  draft: "Черновик",
  pending: "Ждёт оплаты",
  paid: "Оплачен",
  expired: "Срок истёк",
};
export type OrderFilter =
  | "all"
  | "lost"
  | "duplicate"
  | "canceled"
  | "succeeded"
  | "pending"
  | "retry_paid"
  | "recovered";
export function countLabel(value: number, forms: [string, string, string]) {
  const mod100 = value % 100;
  const mod10 = value % 10;
  return `${value} ${forms[mod100 >= 11 && mod100 <= 14 ? 2 : mod10 === 1 ? 0 : mod10 >= 2 && mod10 <= 4 ? 1 : 2]}`;
}
export function filterOrders(
  orders: FinanceOrder[],
  filter: OrderFilter,
  search: string,
  method = "all",
  night = false,
) {
  const query = search.trim().toLocaleLowerCase("ru-RU");
  return orders.filter((order) => {
    if (filter === "retry_paid" && order.status !== "canceled") return false;
    if (filter !== "all" && order.signal !== filter && order.status !== filter)
      return false;
    if (method !== "all" && order.method !== method) return false;
    if (night) {
      const hour = Number(
        new Intl.DateTimeFormat("en-GB", {
          hour: "2-digit",
          hourCycle: "h23",
          timeZone: "Asia/Vladivostok",
        }).format(new Date(order.createdAt)),
      );
      if (hour >= 6) return false;
    }
    return (
      !query ||
      [
        order.number,
        order.description,
        order.customer.name,
        order.customer.email,
        order.paymentId,
        order.orderKey,
      ].some((v) => v.toLocaleLowerCase("ru-RU").includes(query))
    );
  });
}
export async function financeRequest<T>(
  kind: "action" | "chat" | "settings" | "connection",
  payload: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch("/resources/finance", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, payload }),
    signal,
  });
  const result = await response.json();
  if (!response.ok) {
    const detail =
      result.detail || result.error || result.message || result.title;
    throw new Error(
      Array.isArray(detail)
        ? detail.join(". ")
        : detail || "Не удалось выполнить операцию",
    );
  }
  return result as T;
}
