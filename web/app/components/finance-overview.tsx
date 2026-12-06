import {
  IconCircleArrowDownLeftFilled as ArrowDownLeft,
  IconArrowBigRightFilled as ArrowRight,
  IconCircleArrowUpRightFilled as ArrowUpRight,
  IconAlertCircleFilled as CircleAlert,
  IconCreditCardFilled as CreditCard,
  IconFileTextFilled as FileText,
  IconZoomScanFilled as ScanSearch,
  IconSparklesFilled as Sparkles,
  IconCashBanknoteFilled as Wallet,
} from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { sectionUrl, useDashboard } from "~/lib/dashboard-context";
import { countLabel, localDate, methodLabels, money } from "~/lib/finance";
import type { FinanceOrder } from "~/lib/finance.types";
import { PageTitle, SectionTitle } from "./finance-ui";
import { Button } from "./ui/button";

const dayKey = (date: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Vladivostok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

function RevenueChart({
  orders,
  now,
}: {
  orders: FinanceOrder[];
  now: string;
}) {
  const [period, setPeriod] = useState(7);
  const [hovered, setHovered] = useState<number | null>(null);
  const days = useMemo(
    () =>
      Array.from({ length: period }, (_, i) => {
        const date = new Date(Date.parse(now) - (period - i - 1) * 86_400_000);
        const items = orders.filter(
          (row) => dayKey(new Date(row.createdAt)) === dayKey(date),
        );
        return {
          date,
          paid: items
            .filter((row) => row.status === "succeeded")
            .reduce(
              (sum, row) => sum + row.amountKopecks - row.refundKopecks,
              0,
            ),
          lost: items
            .filter((row) => row.signal === "lost")
            .reduce((sum, row) => sum + row.amountKopecks, 0),
        };
      }),
    [orders, now, period],
  );
  const max = Math.max(
    100,
    ...days.map((day) => day.paid),
    ...days.map((day) => day.lost),
  );
  const point = (index: number, value: number) => [
    48 + (index * 560) / (days.length - 1),
    172 - (value / max) * 145,
  ];
  const paidPath = days
    .map((day, i) => `${i ? "L" : "M"}${point(i, day.paid).join(",")}`)
    .join(" ");
  const lostPath = days
    .map((day, i) => `${i ? "L" : "M"}${point(i, day.lost).join(",")}`)
    .join(" ");
  const active = days[hovered ?? days.length - 1];
  return (
    <section className="min-w-0 rounded-xl border border-border/70 p-5 md:p-6">
      <SectionTitle
        title="Динамика платежей"
        description="Оплаты за вычетом возвратов и реальные потери"
      >
        <select
          className="finance-select text-xs"
          aria-label="Период графика"
          value={period}
          onChange={(event) => {
            setPeriod(Number(event.target.value));
            setHovered(null);
          }}
        >
          <option value="7">7 дней</option>
          <option value="2">2 дня</option>
        </select>
      </SectionTitle>
      <div className="mb-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className="text-2xl font-semibold tabular-nums">
          {money(days.reduce((sum, day) => sum + day.paid, 0))}
        </span>
        <span className="text-xs text-muted-foreground">
          за {period === 7 ? "неделю" : "два дня"}
        </span>
      </div>
      <svg
        viewBox="0 0 640 215"
        className="mt-3 w-full"
        role="img"
        aria-label={`Оплаты и потерянная выручка за ${period} дней`}
      >
        <title>Динамика оплат</title>
        <desc>
          {days
            .map(
              (day) =>
                `${localDate(day.date.toISOString())}: оплачено ${money(day.paid)}, потеряно ${money(day.lost)}`,
            )
            .join("; ")}
        </desc>
        {[0, 1, 2, 3].map((i) => (
          <g key={i}>
            <line
              x1="48"
              x2="608"
              y1={27 + i * 48.33}
              y2={27 + i * 48.33}
              stroke="var(--border)"
              strokeDasharray="3 4"
            />
            <text
              x="0"
              y={31 + i * 48.33}
              fill="var(--muted-foreground)"
              fontSize="10"
            >
              {Math.round((max * (1 - i / 3)) / 100_000)} тыс.
            </text>
          </g>
        ))}
        <path
          d={`${paidPath} L608,172 L48,172 Z`}
          fill="var(--muted)"
          opacity=".55"
        />
        <path
          d={lostPath}
          fill="none"
          stroke="var(--chart-loss)"
          strokeWidth="2"
          strokeDasharray="4 5"
        />
        <path
          d={paidPath}
          fill="none"
          stroke="var(--foreground)"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        {days.map((day, i) => (
          <g
            key={i}
            onMouseEnter={() => setHovered(i)}
            onMouseLeave={() => setHovered(null)}
          >
            <circle
              cx={point(i, day.paid)[0]}
              cy={point(i, day.paid)[1]}
              r={hovered === i ? 5 : 3.5}
              fill="var(--background)"
              stroke="var(--foreground)"
              strokeWidth="2"
            />
            <rect
              x={point(i, 0)[0] - 25}
              y="15"
              width="50"
              height="165"
              fill="transparent"
            />
            <text
              x={point(i, 0)[0]}
              y="203"
              textAnchor="middle"
              fill="var(--muted-foreground)"
              fontSize="10"
            >
              {new Intl.DateTimeFormat("ru-RU", {
                day: "numeric",
                month: "short",
                timeZone: "Asia/Vladivostok",
              }).format(day.date)}
            </text>
          </g>
        ))}
      </svg>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3 bg-foreground" />
            Оплачено
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3 bg-chart-loss" />
            Потеряно
          </span>
        </span>
        <span className="tabular-nums">
          {localDate(active.date.toISOString())} · {money(active.paid)}
        </span>
      </div>
    </section>
  );
}

export function FinanceOverview() {
  const { snapshot, ask, prepareInvoices, showOrder } = useDashboard();
  const { audit, orders, profile } = snapshot;
  const lost = orders
    .filter((row) => row.signal === "lost")
    .sort((a, b) => b.amountKopecks - a.amountKopecks);
  const duplicates = orders.filter((row) => row.signal === "duplicate");
  const draftCount = snapshot.invoices.filter(
    (invoice) => invoice.status === "draft",
  ).length;
  const payable = lost.filter(
    (row) =>
      row.amountKopecks >= profile.rules.minAmountKopecks &&
      !snapshot.invoices.some(
        (invoice) => invoice.orderId === row.id && invoice.status !== "expired",
      ),
  );
  const metrics = [
    {
      title: "Успешные оплаты",
      value: money(audit.successfulKopecks),
      detail: countLabel(
        orders.filter((row) => row.status === "succeeded").length,
        ["платёж", "платежа", "платежей"],
      ),
      icon: Wallet,
      href: sectionUrl(profile.id, "orders", "succeeded"),
    },
    {
      title: "Можно вернуть",
      value: money(audit.lostKopecks),
      detail: countLabel(audit.lostCount, [
        "потерянная оплата",
        "потерянные оплаты",
        "потерянных оплат",
      ]),
      icon: ScanSearch,
      href: sectionUrl(profile.id, "orders", "lost"),
    },
    {
      title: "Возвращено с ассистентом",
      value: money(audit.recoveredKopecks),
      detail: countLabel(
        snapshot.invoices.filter((invoice) => invoice.status === "paid").length,
        ["оплаченный счёт", "оплаченных счёта", "оплаченных счетов"],
      ),
      icon: ArrowDownLeft,
      href: sectionUrl(profile.id, "invoices"),
    },
    {
      title: "Возможные дубли",
      value: money(audit.duplicateKopecks),
      detail: `${countLabel(audit.duplicateCount, ["платёж", "платежа", "платежей"])} для проверки`,
      icon: CreditCard,
      href: sectionUrl(profile.id, "refunds"),
    },
  ];
  return (
    <div className="space-y-8">
      <PageTitle
        title="Обзор"
        description={`${profile.name} · финансы магазина под контролем`}
      >
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            ask(
              "Проведи полный аудит платежей и возвратов: найди реальные потери, дубли и аномалии способов оплаты. Объясни основания.",
            )
          }
        >
          <Sparkles className="size-3.5" />
          Провести ИИ-аудит
        </Button>
      </PageTitle>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map(({ title, value, detail, icon: Icon, href }, index) => (
          <Link
            key={title}
            to={href}
            className="group rounded-xl bg-muted/50 p-5 transition-colors hover:bg-muted"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                {title}
              </span>
              <Icon className="size-4 text-muted-foreground" />
            </div>
            <p className="mt-4 text-2xl font-semibold tabular-nums lg:text-3xl">
              {value}
            </p>
            <p className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className={index === 2 ? "text-success" : ""}>
                {detail}
              </span>
              <ArrowUpRight className="size-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
            </p>
          </Link>
        ))}
      </div>
      <div className="grid min-w-0 gap-5 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          <RevenueChart orders={orders} now={snapshot.updatedAt} />
        </div>
        <section className="flex min-w-0 flex-col rounded-xl bg-muted/40 p-5 md:p-6">
          <SectionTitle title="Требуют внимания">
            <span className="text-xs text-muted-foreground">
              {audit.lostCount + duplicates.length}
            </span>
          </SectionTitle>
          <div className="space-y-5">
            <button
              className="flex w-full items-start gap-3 text-left"
              onClick={() =>
                ask(
                  "Найди ночные отмены дороже 3 000 ₽ за последние два дня. Исключи тех, кто оплатил позже, и объясни причины.",
                )
              }
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-warning-soft text-warning">
                <CircleAlert className="size-4" />
              </span>
              <span>
                <span className="block text-sm font-medium">
                  Отмены без повторной оплаты
                </span>
                <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                  {countLabel(audit.lostCount, ["заказ", "заказа", "заказов"])}{" "}
                  · {money(audit.lostKopecks)}
                  <br />
                  Ассистент поможет вернуть покупателей
                </span>
              </span>
            </button>
            <Link
              to={sectionUrl(profile.id, "refunds")}
              className="flex items-start gap-3"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background">
                <CreditCard className="size-4 text-muted-foreground" />
              </span>
              <span>
                <span className="block text-sm font-medium">
                  Проверьте двойные списания
                </span>
                <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                  {countLabel(duplicates.length, [
                    "платёж",
                    "платежа",
                    "платежей",
                  ])}{" "}
                  без полного возврата
                  <br />
                  Сумма риска — {money(audit.duplicateKopecks)}
                </span>
              </span>
            </Link>
            <Link
              to={sectionUrl(profile.id, "invoices")}
              className="flex items-start gap-3"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background">
                <FileText className="size-4 text-muted-foreground" />
              </span>
              <span>
                <span className="block text-sm font-medium">
                  {draftCount
                    ? "Черновики ждут решения"
                    : "Контроль повторных счетов"}
                </span>
                <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                  {draftCount
                    ? `${countLabel(draftCount, ["счёт", "счёта", "счетов"])} нужно проверить и подтвердить`
                    : "Создайте счёт для потерянного заказа"}
                </span>
              </span>
            </Link>
          </div>
          <Button
            className="mt-6 w-full"
            onClick={() =>
              ask(
                "С каких заказов начать возврат выручки? Покажи 3 самых перспективных заказа с объяснениями.",
              )
            }
          >
            <Sparkles className="size-3.5" />
            Разобрать с ассистентом
            <ArrowRight className="ml-auto size-3.5" />
          </Button>
        </section>
      </div>
      <section className="min-w-0">
        <SectionTitle
          title="Потерянные оплаты"
          description="Отменённые заказы, по которым не найдено успешной повторной оплаты"
        >
          <Link
            className="inline-flex items-center gap-1 text-xs font-medium"
            to={sectionUrl(profile.id, "orders", "lost")}
          >
            Все {lost.length} заказов
            <ArrowUpRight className="size-3.5" />
          </Link>
        </SectionTitle>
        <div className="overflow-x-auto rounded-xl border border-border/70">
          <table className="finance-table">
            <thead>
              <tr>
                <th>Заказ / покупатель</th>
                <th>Описание</th>
                <th>Способ оплаты</th>
                <th className="text-right">Сумма</th>
                <th>Причина отмены</th>
                <th>
                  <span className="sr-only">Действия</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {lost.slice(0, 5).map((row) => (
                <tr key={row.id}>
                  <td>
                    <button
                      className="text-left"
                      onClick={() => showOrder(row.id)}
                    >
                      <span className="font-medium">{row.number}</span>
                      <span className="mt-1 block text-xs text-muted-foreground">
                        {row.customer.name}
                      </span>
                    </button>
                  </td>
                  <td>
                    <span className="line-clamp-1 max-w-64 text-muted-foreground">
                      {row.description}
                    </span>
                  </td>
                  <td className="text-muted-foreground">
                    {methodLabels[row.method]}
                  </td>
                  <td className="text-right font-medium tabular-nums whitespace-nowrap">
                    {money(row.amountKopecks)}
                  </td>
                  <td>
                    <span className="status-pill status-muted">
                      {row.cancellationReason === "insufficient_funds"
                        ? "Недостаточно средств"
                        : row.cancellationReason?.includes("3") ||
                            row.cancellationReason === "3d_secure_failed"
                          ? "Не пройден 3DS"
                          : row.cancellationReason ===
                              "payment_method_limit_exceeded"
                            ? "Лимит способа оплаты"
                            : "Оплата прервана"}
                    </span>
                  </td>
                  <td>
                    <button
                      className="inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap hover:underline"
                      onClick={() => showOrder(row.id)}
                    >
                      Разобрать
                      <ArrowUpRight className="size-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {countLabel(audit.retryPaidCount, [
              "отмена исключена",
              "отмены исключены",
              "отмен исключены",
            ])}
            : клиент успешно оплатил позже.
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={!payable.length}
            onClick={() =>
              prepareInvoices(payable.slice(0, 5).map((row) => row.id))
            }
          >
            Подготовить счета
            <ArrowRight className="size-3.5" />
          </Button>
        </div>
      </section>
      <section>
        <SectionTitle
          title="Конверсия способов оплаты"
          description="Доля успешных попыток в демонстрационной истории"
        />
        <div className="grid gap-4 md:grid-cols-3">
          {(["bank_card", "sbp", "sberbank"] as const).map((method) => {
            const attempts = orders.filter((row) => row.method === method);
            const paid = attempts.filter(
              (row) => row.status === "succeeded",
            ).length;
            const rate = attempts.length
              ? Math.round((paid / attempts.length) * 100)
              : 0;
            return (
              <button
                key={method}
                className="rounded-xl bg-muted/40 p-5 text-left hover:bg-muted/70"
                onClick={() =>
                  ask(
                    `Проанализируй способ оплаты «${methodLabels[method]}»: причины отмен и рекомендации по конверсии.`,
                  )
                }
              >
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium">{methodLabels[method]}</span>
                  <span className="tabular-nums">{rate}%</span>
                </div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-foreground/65"
                    style={{ width: `${rate}%` }}
                  />
                </div>
                <p className="mt-3 text-xs text-muted-foreground">
                  {paid} из {attempts.length} попыток оплачены
                </p>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
