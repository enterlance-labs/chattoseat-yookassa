import {
  IconCopyFilled as Copy,
  IconFileTextFilled as FileText,
  IconMessageCircleFilled as MessageCircle,
  IconShieldCheckFilled as ShieldCheck,
  IconSparklesFilled as Sparkles,
} from "@tabler/icons-react";
import { useEffect, useState } from "react";
import type { DashboardContext } from "~/lib/dashboard-context";
import {
  countLabel,
  invoiceLabels,
  localDate,
  methodLabels,
  money,
  signalLabels,
} from "~/lib/finance";
import { Modal, Status } from "./finance-ui";
import { Button } from "./ui/button";

export type FinanceDialogState =
  | { kind: "order" | "invoice" | "refund"; id: string }
  | { kind: "prepare"; ids: string[] };

export function FinanceDialog({
  state: nextState,
  onClose,
  onChange,
  context,
}: {
  state: FinanceDialogState | null;
  onClose: () => void;
  onChange: (state: FinanceDialogState) => void;
  context: DashboardContext;
}) {
  const { snapshot, act, pending } = context;
  const [lastState, setLastState] = useState(nextState);
  const [discount, setDiscount] = useState(
    Math.min(5, snapshot.profile.rules.maxDiscountPercent),
  );
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (nextState) {
      setLastState(nextState);
      setCopied(false);
      if (nextState.kind === "prepare")
        setDiscount(Math.min(5, snapshot.profile.rules.maxDiscountPercent));
    }
  }, [nextState, snapshot.profile.rules.maxDiscountPercent]);
  const state = nextState || lastState;
  if (!state) return null;
  const order =
    "id" in state
      ? snapshot.orders.find((row) => row.id === state.id)
      : undefined;
  const invoice =
    state.kind === "invoice"
      ? snapshot.invoices.find((row) => row.id === state.id)
      : undefined;
  const selected =
    state.kind === "prepare"
      ? snapshot.orders.filter((row) => state.ids.includes(row.id))
      : [];
  const title =
    state.kind === "prepare"
      ? "Подготовить счета"
      : state.kind === "invoice"
        ? "Счёт на повторную оплату"
        : state.kind === "refund"
          ? "Проверить возврат"
          : `Заказ ${order?.number || ""}`;

  async function prepare() {
    if (state?.kind !== "prepare") return;
    try {
      const next = await act({
        intent: "prepare_invoices",
        orderIds: state.ids,
        discountPercent: discount,
      });
      const prepared = next.invoices.find(
        (row) => state.ids.includes(row.orderId) && row.status === "draft",
      );
      if (state.ids.length === 1 && prepared)
        onChange({ kind: "invoice", id: prepared.id });
      else onClose();
    } catch {
      /* The shell displays the server's validation error. */
    }
  }

  async function confirm() {
    try {
      if (invoice?.status === "draft")
        await act({ intent: "confirm_invoice", invoiceId: invoice.id });
      else if (invoice?.status === "pending")
        await act({ intent: "simulate_payment", invoiceId: invoice.id });
      else if (state?.kind === "refund" && order) {
        await act({ intent: "approve_refund", orderId: order.id });
        onClose();
      }
    } catch {
      /* The shell displays the server's validation error. */
    }
  }

  return (
    <Modal
      open={nextState !== null}
      onClose={onClose}
      title={title}
      description={
        state.kind === "prepare"
          ? "Сначала создадим черновики. Каждый счёт потребует вашего подтверждения."
          : state.kind === "invoice"
            ? `${snapshot.profile.name} · демонстрационный счёт`
            : state.kind === "refund"
              ? "Сверьте заказ и сумму перед подтверждением демовозврата."
              : `${localDate(order?.createdAt || snapshot.updatedAt, true)} · время Владивостока`
      }
    >
      {state.kind === "prepare" ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void prepare();
          }}
          className="space-y-5"
        >
          <div className="space-y-3 rounded-xl bg-muted/50 p-4">
            {selected.map((row) => (
              <div
                key={row.id}
                className="flex items-start justify-between gap-3 text-sm"
              >
                <div>
                  <p className="font-medium">{row.customer.name}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {row.number} · {row.description}
                  </p>
                </div>
                <span className="shrink-0 tabular-nums">
                  {money(row.amountKopecks)}
                </span>
              </div>
            ))}
          </div>
          <label
            className="block text-sm font-medium"
            htmlFor="invoice-discount"
          >
            Скидка, %
            <input
              className="finance-input mt-2 w-full"
              id="invoice-discount"
              type="number"
              min="0"
              max={snapshot.profile.rules.maxDiscountPercent}
              step="1"
              required
              value={discount}
              onChange={(event) => setDiscount(Number(event.target.value))}
            />
            <span className="mt-2 block text-xs font-normal text-muted-foreground">
              По правилам магазина — до{" "}
              {snapshot.profile.rules.maxDiscountPercent}%. Срок счёта —{" "}
              {snapshot.profile.rules.invoiceTtlHours} ч.
            </span>
          </label>
          <div className="flex justify-between text-sm">
            <span>К повторной оплате</span>
            <strong className="tabular-nums">
              {money(
                selected.reduce(
                  (sum, row) =>
                    sum +
                    Math.round((row.amountKopecks * (100 - discount)) / 100),
                  0,
                ),
              )}
            </strong>
          </div>
          <Button type="submit" loading={pending} className="w-full">
            <FileText className="size-4" />
            Подготовить{" "}
            {selected.length > 1
              ? countLabel(selected.length, [
                  "черновик",
                  "черновика",
                  "черновиков",
                ])
              : "черновик"}
          </Button>
        </form>
      ) : invoice ? (
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <span
              className={`status-pill ${invoice.status === "paid" ? "status-success" : "status-muted"}`}
            >
              {invoiceLabels[invoice.status]}
            </span>
            <span className="font-mono text-xs text-muted-foreground">
              {invoice.id.slice(0, 18)}
            </span>
          </div>
          <div>
            <p className="text-sm font-medium">{invoice.customerName}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Действует до {localDate(invoice.expiresAt, true)}
            </p>
          </div>
          <div className="space-y-3 rounded-xl bg-muted/50 p-4">
            {invoice.cart.map((item, index) => (
              <div key={index} className="flex justify-between gap-4 text-sm">
                <span>
                  {item.description}
                  {item.quantity > 1 && (
                    <span className="ml-2 text-muted-foreground">
                      × {item.quantity}
                    </span>
                  )}
                </span>
                <span className="shrink-0 tabular-nums">
                  {money(item.priceKopecks * item.quantity)}
                </span>
              </div>
            ))}
            <div className="flex justify-between border-t border-border pt-3 text-sm font-semibold">
              <span>
                Итого
                {invoice.discountPercent
                  ? ` · скидка ${invoice.discountPercent}%`
                  : ""}
              </span>
              <span>{money(invoice.amountKopecks)}</span>
            </div>
          </div>
          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground">
                Текст напоминания
              </p>
              <Button
                variant="ghost"
                size="xs"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(invoice.reminder);
                    setCopied(true);
                  } catch {
                    setCopied(false);
                  }
                }}
              >
                <Copy className="size-3" />
                {copied ? "Скопировано" : "Копировать"}
              </Button>
            </div>
            <p className="rounded-lg bg-muted/50 p-4 text-sm leading-relaxed">
              {invoice.reminder}
            </p>
          </div>
          {invoice.status === "draft" && (
            <>
              <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
                <ShieldCheck className="size-4 shrink-0" />
                Проверьте корзину, скидку и получателя. Подтверждение создаст
                счёт в деморежиме.
              </p>
              <Button
                className="w-full"
                loading={pending}
                onClick={() => void confirm()}
              >
                Подтвердить создание
              </Button>
            </>
          )}
          {invoice.status === "pending" && (
            <>
              <p className="text-xs text-muted-foreground">
                Демооплата покажет, как счёт увеличивает возвращённую выручку.
              </p>
              <Button
                className="w-full"
                loading={pending}
                onClick={() => void confirm()}
              >
                Провести демооплату
              </Button>
            </>
          )}
          {invoice.status === "paid" && (
            <p className="text-sm text-success">
              Оплата учтена в возвращённой выручке.
            </p>
          )}
        </div>
      ) : order ? (
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">{order.customer.name}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {order.customer.email}
              </p>
            </div>
            <Status order={order} />
          </div>
          <div className="space-y-3 rounded-xl bg-muted/50 p-4">
            {order.items.map((item, index) => (
              <div className="flex justify-between gap-4 text-sm" key={index}>
                <span>
                  {item.description} × {item.quantity}
                </span>
                <span className="shrink-0 tabular-nums">
                  {money(item.quantity * item.priceKopecks)}
                </span>
              </div>
            ))}
            <div className="flex justify-between border-t border-border pt-3 text-sm font-semibold">
              <span>Сумма заказа</span>
              <span>{money(order.amountKopecks)}</span>
            </div>
          </div>
          <dl className="space-y-3 text-xs">
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Способ оплаты</dt>
              <dd>{methodLabels[order.method]}</dd>
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-muted-foreground">Платёж</dt>
              <dd className="break-all font-mono">{order.paymentId}</dd>
            </div>
            {order.refundKopecks > 0 && (
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Уже возвращено</dt>
                <dd>{money(order.refundKopecks)}</dd>
              </div>
            )}
          </dl>
          <div className="rounded-xl bg-muted/50 p-4">
            <p className="mb-2 flex items-center gap-2 text-xs font-medium">
              <Sparkles className="size-3.5" />
              {signalLabels[order.signal]}
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {order.evidence || "Аномалий по этому платежу не обнаружено."}
            </p>
          </div>
          {state.kind === "refund" ? (
            <>
              <div className="flex justify-between text-sm">
                <span>Сумма демовозврата</span>
                <strong>
                  {money(order.amountKopecks - order.refundKopecks)}
                </strong>
              </div>
              <Button
                className="w-full"
                loading={pending}
                onClick={() => void confirm()}
              >
                Подтвердить демовозврат
              </Button>
            </>
          ) : (
            <div className="flex flex-wrap gap-2">
              {order.signal === "lost" && (
                <Button
                  onClick={() => onChange({ kind: "prepare", ids: [order.id] })}
                >
                  Подготовить счёт
                </Button>
              )}
              {order.signal === "duplicate" && (
                <Button
                  onClick={() => onChange({ kind: "refund", id: order.id })}
                >
                  Проверить возврат
                </Button>
              )}
              <Button
                variant="outline"
                onClick={() => {
                  context.ask(
                    `Разбери заказ ${order.number} (${order.id}): почему возникла проблема и что делать?`,
                  );
                  onClose();
                }}
              >
                <MessageCircle className="size-4" />
                Спросить ассистента
              </Button>
            </div>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          Запись больше недоступна. Обновите данные магазина.
        </p>
      )}
    </Modal>
  );
}
