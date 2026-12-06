import {
  IconArrowBigDownFilled as ArrowDown,
  IconCircleArrowUpRightFilled as ArrowUpRight,
  IconCheckFilled as Check,
  IconCircleChevronLeftFilled as ChevronLeft,
  IconCircleChevronRightFilled as ChevronRight,
  IconFileTextFilled as FileText,
  IconSearchFilled as Search,
  IconShieldCheckFilled as ShieldCheck,
  IconSparklesFilled as Sparkles,
} from "@tabler/icons-react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { useDashboard } from "~/lib/dashboard-context";
import {
  filterOrders,
  invoiceLabels,
  localDate,
  methodLabels,
  money,
  type OrderFilter,
} from "~/lib/finance";
import type { Invoice } from "~/lib/finance.types";
import { Empty, PageTitle, SectionTitle, Signal, Status } from "./finance-ui";
import { Button } from "./ui/button";
import { MerchantSettings } from "./merchant-settings";

const validFilters: OrderFilter[] = [
  "all",
  "lost",
  "duplicate",
  "canceled",
  "succeeded",
  "pending",
  "retry_paid",
  "recovered",
];

export function FinanceOrders() {
  const { snapshot, showOrder, prepareInvoices, showInvoice, ask, pending } =
    useDashboard();
  const [params, setParams] = useSearchParams();
  const rawFilter = params.get("filter") as OrderFilter;
  const filter = validFilters.includes(rawFilter) ? rawFilter : "all";
  const [search, setSearch] = useState("");
  const [method, setMethod] = useState("all");
  const [night, setNight] = useState(false);
  const [minimum, setMinimum] = useState("");
  const [days, setDays] = useState("all");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  useEffect(() => {
    setPage(1);
    setSelected([]);
  }, [filter, search, method, night, minimum, days]);
  const rows = useMemo(
    () =>
      filterOrders(snapshot.orders, filter, search, method, night)
        .filter(
          (row) =>
            (!minimum || row.amountKopecks >= Number(minimum) * 100) &&
            (days === "all" ||
              Date.parse(row.createdAt) >=
                Date.parse(snapshot.updatedAt) - Number(days) * 86_400_000),
        )
        .sort((a, b) =>
          sort === "amount"
            ? b.amountKopecks - a.amountKopecks
            : Date.parse(b.createdAt) - Date.parse(a.createdAt),
        ),
    [
      snapshot.orders,
      snapshot.updatedAt,
      filter,
      search,
      method,
      night,
      minimum,
      days,
      sort,
    ],
  );
  const pages = Math.max(1, Math.ceil(rows.length / 10));
  const currentPage = Math.min(page, pages);
  const visible = rows.slice((currentPage - 1) * 10, currentPage * 10);
  const activeInvoice = (orderId: string) =>
    snapshot.invoices.find(
      (invoice) => invoice.orderId === orderId && invoice.status !== "expired",
    );
  const eligible = visible.filter(
    (row) =>
      row.signal === "lost" &&
      row.amountKopecks >= snapshot.profile.rules.minAmountKopecks &&
      !activeInvoice(row.id),
  );
  function changeFilter(value: OrderFilter) {
    const next = new URLSearchParams(params);
    if (value === "all") next.delete("filter");
    else next.set("filter", value);
    setParams(next, { preventScrollReset: true });
  }
  function toggle(id: string) {
    setSelected((previous) =>
      previous.includes(id)
        ? previous.filter((value) => value !== id)
        : [...previous, id],
    );
  }
  const tabs: { value: OrderFilter; label: string; count: number }[] = [
    { value: "all", label: "Все заказы", count: snapshot.orders.length },
    { value: "lost", label: "Потерянные", count: snapshot.audit.lostCount },
    {
      value: "duplicate",
      label: "Дубли",
      count: snapshot.audit.duplicateCount,
    },
    {
      value: "retry_paid",
      label: "Оплатили позже",
      count: snapshot.audit.retryPaidCount,
    },
  ];
  return (
    <div>
      <PageTitle
        title="Заказы"
        description="Вся история оплат, отмен и повторных попыток в одном месте"
      >
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            ask(
              "Проанализируй все заказы: найди реальные потери и возможные дубли, учитывай последующие успешные оплаты и возвраты.",
            )
          }
        >
          <Sparkles className="size-3.5" />
          Разобрать с ассистентом
        </Button>
      </PageTitle>
      <div className="mb-5 flex flex-wrap gap-1 rounded-lg bg-muted/50 p-1 sm:w-fit">
        {tabs.map((tab) => (
          <button
            key={tab.value}
            onClick={() => changeFilter(tab.value)}
            aria-pressed={filter === tab.value}
            className="filter-tab"
          >
            {tab.label}
            <span className="ml-2 text-xs text-muted-foreground">
              {tab.count}
            </span>
          </button>
        ))}
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        <label className="relative min-w-48 flex-1">
          <span className="sr-only">Поиск заказов</span>
          <Search className="absolute top-3 left-3 size-4 text-muted-foreground" />
          <input
            className="finance-input w-full pl-9"
            placeholder="Заказ, покупатель или платёж…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <select
          className="finance-select"
          value={method}
          onChange={(event) => setMethod(event.target.value)}
          aria-label="Способ оплаты"
        >
          <option value="all">Все способы оплаты</option>
          <option value="bank_card">Банковская карта</option>
          <option value="sbp">СБП</option>
          <option value="sberbank">SberPay</option>
        </select>
        <select
          className="finance-select"
          value={
            ["succeeded", "canceled", "pending"].includes(filter)
              ? filter
              : "all"
          }
          onChange={(event) => changeFilter(event.target.value as OrderFilter)}
          aria-label="Статус заказа"
        >
          <option value="all">Все статусы</option>
          <option value="succeeded">Оплачен</option>
          <option value="canceled">Отменён</option>
          <option value="pending">Ожидает оплаты</option>
        </select>
        <select
          className="finance-select"
          value={days}
          onChange={(event) => setDays(event.target.value)}
          aria-label="Период заказов"
        >
          <option value="all">За всё время</option>
          <option value="2">Последние 2 дня</option>
          <option value="7">Последние 7 дней</option>
        </select>
        <input
          className="finance-input w-36"
          type="number"
          min="0"
          step="1"
          placeholder="Сумма от, ₽"
          aria-label="Минимальная сумма в рублях"
          value={minimum}
          onChange={(event) => setMinimum(event.target.value)}
        />
        <label className="flex h-10 items-center gap-2 rounded-lg border border-border px-3 text-xs">
          <input
            className="accent-foreground"
            type="checkbox"
            checked={night}
            onChange={(event) => setNight(event.target.checked)}
          />
          Ночные, 00–06
        </label>
      </div>
      {selected.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted p-3">
          <span className="text-sm">Выбрано заказов: {selected.length}</span>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => setSelected([])}>
              Снять выбор
            </Button>
            <Button
              size="sm"
              disabled={pending}
              onClick={() => prepareInvoices(selected)}
            >
              Подготовить счета
              <FileText className="size-3.5" />
            </Button>
          </div>
        </div>
      )}
      {rows.length ? (
        <>
          <div className="overflow-x-auto rounded-xl border border-border/70">
            <table className="finance-table">
              <thead>
                <tr>
                  <th className="w-10">
                    <input
                      type="checkbox"
                      aria-label="Выбрать доступные потерянные заказы на странице"
                      disabled={!eligible.length}
                      checked={
                        eligible.length > 0 &&
                        eligible.every((row) => selected.includes(row.id))
                      }
                      onChange={(event) =>
                        setSelected(
                          event.target.checked
                            ? [
                                ...new Set([
                                  ...selected,
                                  ...eligible.map((row) => row.id),
                                ]),
                              ]
                            : selected.filter(
                                (id) => !eligible.some((row) => row.id === id),
                              ),
                        )
                      }
                    />
                  </th>
                  <th>Заказ / покупатель</th>
                  <th>Статус</th>
                  <th>
                    <button
                      className="inline-flex items-center gap-1"
                      onClick={() =>
                        setSort(sort === "amount" ? "newest" : "amount")
                      }
                      aria-label="Сортировать по сумме"
                    >
                      Сумма
                      <ArrowDown className="size-3" />
                    </button>
                  </th>
                  <th>Способ оплаты</th>
                  <th>Результат проверки</th>
                  <th>Создан</th>
                  <th>
                    <span className="sr-only">Действия</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => {
                  const invoice = activeInvoice(row.id);
                  return (
                    <tr key={row.id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Выбрать заказ ${row.number}`}
                          disabled={
                            !eligible.some((value) => value.id === row.id)
                          }
                          checked={selected.includes(row.id)}
                          onChange={() => toggle(row.id)}
                        />
                      </td>
                      <td>
                        <button
                          className="text-left"
                          onClick={() => showOrder(row.id)}
                        >
                          <span className="font-medium hover:underline">
                            {row.number}
                          </span>
                          <span className="mt-1 block text-xs text-muted-foreground">
                            {row.customer.name}
                          </span>
                        </button>
                      </td>
                      <td>
                        <Status order={row} />
                      </td>
                      <td className="font-medium tabular-nums whitespace-nowrap">
                        {money(row.amountKopecks)}
                      </td>
                      <td className="text-muted-foreground whitespace-nowrap">
                        {methodLabels[row.method]}
                      </td>
                      <td>
                        <Signal order={row} />
                      </td>
                      <td className="text-xs text-muted-foreground whitespace-nowrap">
                        {localDate(row.createdAt, true)}
                      </td>
                      <td>
                        {invoice ? (
                          <button
                            className="text-xs font-medium whitespace-nowrap hover:underline"
                            onClick={() => showInvoice(invoice.id)}
                          >
                            Счёт
                            <ArrowUpRight className="ml-1 inline size-3" />
                          </button>
                        ) : (
                          <button
                            className="text-xs font-medium whitespace-nowrap hover:underline"
                            onClick={() => showOrder(row.id)}
                          >
                            Подробнее
                            <ArrowUpRight className="ml-1 inline size-3" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
            <span>
              {rows.length} заказов ·{" "}
              {money(rows.reduce((sum, row) => sum + row.amountKopecks, 0))}
            </span>
            <div className="flex items-center gap-2">
              <span className="mr-2">
                Страница {currentPage} из {pages}
              </span>
              <Button
                variant="outline"
                size="icon-sm"
                disabled={currentPage === 1}
                onClick={() => setPage(currentPage - 1)}
                aria-label="Предыдущая страница"
              >
                <ChevronLeft />
              </Button>
              <Button
                variant="outline"
                size="icon-sm"
                disabled={currentPage === pages}
                onClick={() => setPage(currentPage + 1)}
                aria-label="Следующая страница"
              >
                <ChevronRight />
              </Button>
            </div>
          </div>
        </>
      ) : (
        <Empty
          title="Заказы не найдены"
          description="Попробуйте другое имя, номер заказа или измените фильтры."
        >
          <Button
            variant="outline"
            onClick={() => {
              changeFilter("all");
              setSearch("");
              setMethod("all");
              setNight(false);
              setMinimum("");
              setDays("all");
            }}
          >
            Сбросить фильтры
          </Button>
        </Empty>
      )}
    </div>
  );
}

export function FinanceRefunds() {
  const { snapshot, showOrder, showRefund, ask } = useDashboard();
  const [tab, setTab] = useState<"review" | "history">("review");
  const suspects = snapshot.orders.filter((row) => row.signal === "duplicate");
  return (
    <div>
      <PageTitle
        title="Возвраты"
        description="Проверьте возможные двойные списания и историю возвратов"
      >
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            ask(
              "Расследуй возможные двойные списания. Сопоставь заказы и возвраты: исключи полностью возвращённые суммы и покажи основания по каждому случаю.",
            )
          }
        >
          <Sparkles className="size-3.5" />
          Проверить с ассистентом
        </Button>
      </PageTitle>
      <div className="mb-7 grid gap-3 sm:grid-cols-3">
        {[
          {
            label: "Дубли без полного возврата",
            value: money(snapshot.audit.duplicateKopecks),
            detail: `Платежей для проверки: ${suspects.length}`,
          },
          {
            label: "Возвращено покупателям",
            value: money(snapshot.audit.refundedKopecks),
            detail: `Проведено возвратов: ${snapshot.refunds.filter((row) => row.status === "succeeded").length}`,
          },
          {
            label: "В обработке",
            value: money(
              snapshot.refunds
                .filter((row) => row.status === "pending")
                .reduce((sum, row) => sum + row.amountKopecks, 0),
            ),
            detail: "Возвраты с незавершённым статусом",
          },
        ].map((item) => (
          <div key={item.label} className="rounded-xl bg-muted/50 p-5">
            <p className="text-xs text-muted-foreground">{item.label}</p>
            <p className="mt-3 text-2xl font-semibold tabular-nums">
              {item.value}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">{item.detail}</p>
          </div>
        ))}
      </div>
      <div className="mb-5 flex w-fit gap-1 rounded-lg bg-muted/50 p-1">
        <button
          className="filter-tab"
          aria-pressed={tab === "review"}
          onClick={() => setTab("review")}
        >
          К проверке
          <span className="ml-2 text-muted-foreground">{suspects.length}</span>
        </button>
        <button
          className="filter-tab"
          aria-pressed={tab === "history"}
          onClick={() => setTab("history")}
        >
          История возвратов
          <span className="ml-2 text-muted-foreground">
            {snapshot.refunds.length}
          </span>
        </button>
      </div>
      {tab === "review" ? (
        suspects.length ? (
          <div className="overflow-x-auto rounded-xl border border-border/70">
            <table className="finance-table">
              <thead>
                <tr>
                  <th>Заказ / покупатель</th>
                  <th>Основание проверки</th>
                  <th>Оплачено</th>
                  <th>Уже возвращено</th>
                  <th>Остаток к возврату</th>
                  <th>
                    <span className="sr-only">Действие</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {suspects.map((row) => (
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
                      <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
                        {row.evidence}
                      </p>
                    </td>
                    <td className="tabular-nums whitespace-nowrap">
                      {money(row.amountKopecks)}
                    </td>
                    <td className="tabular-nums whitespace-nowrap">
                      {money(row.refundKopecks)}
                    </td>
                    <td className="font-medium tabular-nums whitespace-nowrap">
                      {money(row.amountKopecks - row.refundKopecks)}
                    </td>
                    <td>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => showRefund(row.id)}
                      >
                        Проверить
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="Непроверенных дублей нет"
            description="Полностью возвращённые повторные списания исключены из риска."
          />
        )
      ) : snapshot.refunds.length ? (
        <div className="overflow-x-auto rounded-xl border border-border/70">
          <table className="finance-table">
            <thead>
              <tr>
                <th>Покупатель</th>
                <th>Сумма возврата</th>
                <th>Статус</th>
                <th>Причина</th>
                <th>Дата</th>
                <th>Заказ</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.refunds.map((refund) => (
                <tr key={refund.id}>
                  <td className="font-medium">{refund.customerName}</td>
                  <td className="tabular-nums whitespace-nowrap">
                    {money(refund.amountKopecks)}
                  </td>
                  <td>
                    <span
                      className={`status-pill ${refund.status === "succeeded" ? "status-success" : "status-warning"}`}
                    >
                      {refund.status === "succeeded"
                        ? "Проведён"
                        : "В обработке"}
                    </span>
                  </td>
                  <td className="max-w-xs text-xs text-muted-foreground">
                    {refund.reason}
                  </td>
                  <td className="text-xs text-muted-foreground whitespace-nowrap">
                    {localDate(refund.createdAt, true)}
                  </td>
                  <td>
                    <button
                      className="text-xs hover:underline"
                      onClick={() => showOrder(refund.orderId)}
                    >
                      Открыть
                      <ArrowUpRight className="ml-1 inline size-3" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty
          title="Возвратов пока нет"
          description="Здесь появится история подтверждённых возвратов покупателям."
        />
      )}
      <p className="mt-5 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
        <ShieldCheck className="size-4 shrink-0" />
        Дубль — основание для проверки. Возврат проводится только после вашего
        решения.
      </p>
    </div>
  );
}

export function FinanceInvoices() {
  const { snapshot, showInvoice, prepareInvoices, ask } = useDashboard();
  const [tab, setTab] = useState<"all" | Invoice["status"]>("all");
  const invoices = snapshot.invoices
    .filter((invoice) => tab === "all" || invoice.status === tab)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const eligible = snapshot.orders.filter(
    (row) =>
      row.signal === "lost" &&
      row.amountKopecks >= snapshot.profile.rules.minAmountKopecks &&
      !snapshot.invoices.some(
        (invoice) => invoice.orderId === row.id && invoice.status !== "expired",
      ),
  );
  return (
    <div>
      <PageTitle
        title="Счета на повторную оплату"
        description="От черновика до возвращённой выручки — с вашим подтверждением"
      >
        <Button
          size="sm"
          disabled={!eligible.length}
          onClick={() =>
            prepareInvoices(eligible.slice(0, 5).map((row) => row.id))
          }
        >
          <FileText className="size-3.5" />
          Подготовить счета
        </Button>
      </PageTitle>
      <div className="mb-7 flex flex-wrap items-center justify-between gap-4 rounded-xl bg-muted/50 p-5">
        <div>
          <p className="text-xs text-muted-foreground">Возвращённая выручка</p>
          <p className="mt-2 text-3xl font-semibold tabular-nums">
            {money(snapshot.audit.recoveredKopecks)}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            Только оплаченные повторные счета · демоданные
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            ask(
              "Какие потерянные заказы ещё можно вернуть? Подготовь персональные напоминания и предложи скидку в пределах правил профиля.",
            )
          }
        >
          <Sparkles className="size-3.5" />
          Помочь с дожимом
        </Button>
      </div>
      <div className="mb-5 flex flex-wrap gap-1 rounded-lg bg-muted/50 p-1 sm:w-fit">
        {(["all", "draft", "pending", "paid", "expired"] as const).map(
          (value) => (
            <button
              className="filter-tab"
              key={value}
              aria-pressed={tab === value}
              onClick={() => setTab(value)}
            >
              {value === "all" ? "Все счета" : invoiceLabels[value]}
              <span className="ml-2 text-muted-foreground">
                {
                  snapshot.invoices.filter(
                    (invoice) => value === "all" || invoice.status === value,
                  ).length
                }
              </span>
            </button>
          ),
        )}
      </div>
      {invoices.length ? (
        <div className="overflow-x-auto rounded-xl border border-border/70">
          <table className="finance-table">
            <thead>
              <tr>
                <th>Покупатель / заказ</th>
                <th>Сумма</th>
                <th>Скидка</th>
                <th>Статус</th>
                <th>Срок оплаты</th>
                <th>
                  <span className="sr-only">Действия</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((invoice) => (
                <tr key={invoice.id}>
                  <td>
                    <p className="font-medium">{invoice.customerName}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {snapshot.orders.find((row) => row.id === invoice.orderId)
                        ?.number || invoice.orderId}
                    </p>
                  </td>
                  <td className="font-medium tabular-nums whitespace-nowrap">
                    {money(invoice.amountKopecks)}
                  </td>
                  <td className="text-muted-foreground">
                    {invoice.discountPercent
                      ? `${invoice.discountPercent}%`
                      : "Без скидки"}
                  </td>
                  <td>
                    <span
                      className={`status-pill ${invoice.status === "paid" ? "status-success" : invoice.status === "pending" ? "status-warning" : "status-muted"}`}
                    >
                      {invoiceLabels[invoice.status]}
                    </span>
                  </td>
                  <td className="text-xs text-muted-foreground whitespace-nowrap">
                    {localDate(invoice.expiresAt, true)}
                  </td>
                  <td>
                    <Button
                      variant={invoice.status === "draft" ? "outline" : "ghost"}
                      size="sm"
                      onClick={() => showInvoice(invoice.id)}
                    >
                      {invoice.status === "draft" ? "Проверить" : "Открыть"}
                      <ArrowUpRight className="size-3" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty
          title="Здесь пока нет счетов"
          description="Выберите потерянный заказ, и ассистент подготовит счёт с учётом правил вашего магазина."
        >
          <Button variant="outline" onClick={() => setTab("all")}>
            Все счета
          </Button>
        </Empty>
      )}
    </div>
  );
}

export function FinanceSettings() {
  const { snapshot, act, pending } = useDashboard();
  const [minimum, setMinimum] = useState(
    snapshot.profile.rules.minAmountKopecks / 100,
  );
  const [discount, setDiscount] = useState(
    snapshot.profile.rules.maxDiscountPercent,
  );
  const [hours, setHours] = useState(snapshot.profile.rules.invoiceTtlHours);
  const dirty =
    minimum * 100 !== snapshot.profile.rules.minAmountKopecks ||
    discount !== snapshot.profile.rules.maxDiscountPercent ||
    hours !== snapshot.profile.rules.invoiceTtlHours;
  return (
    <div>
      <PageTitle
        title="Настройки магазина"
        description={`Настройки ${snapshot.profile.name}. Применяются только к этому профилю.`}
      />
      <div className="mb-6">
        <MerchantSettings />
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-3">
        <form
          className="space-y-6 rounded-xl border border-border/70 p-6 xl:col-span-2"
          onSubmit={async (event) => {
            event.preventDefault();
            try {
              await act({
                intent: "update_rules",
                minAmountKopecks: Math.round(minimum * 100),
                maxDiscountPercent: discount,
                invoiceTtlHours: hours,
              });
            } catch {
              /* Validation errors are shown by the shell. */
            }
          }}
        >
          <SectionTitle
            title="Правила дожима"
            description="Ассистент готовит предложения, сервер проверяет ограничения"
          />
          <label className="block" htmlFor="rule-minimum">
            <span className="text-sm font-medium">
              Минимальная сумма заказа, ₽
            </span>
            <p className="mt-1 text-xs text-muted-foreground">
              Заказы ниже порога исключаются из подготовки счетов.
            </p>
            <input
              className="finance-input mt-3 w-full"
              id="rule-minimum"
              required
              type="number"
              min="1"
              max="1000000"
              step="1"
              value={minimum}
              onChange={(event) => setMinimum(Number(event.target.value))}
            />
          </label>
          <label className="block" htmlFor="rule-discount">
            <span className="text-sm font-medium">Максимальная скидка, %</span>
            <p className="mt-1 text-xs text-muted-foreground">
              Даже по просьбе в чате ассистент не сможет превысить этот предел.
            </p>
            <input
              className="finance-input mt-3 w-full"
              id="rule-discount"
              required
              type="number"
              min="0"
              max="50"
              step="1"
              value={discount}
              onChange={(event) => setDiscount(Number(event.target.value))}
            />
          </label>
          <label className="block" htmlFor="rule-hours">
            <span className="text-sm font-medium">
              Срок оплаты счёта, часов
            </span>
            <p className="mt-1 text-xs text-muted-foreground">
              Отсчитывается с момента подтверждения счёта.
            </p>
            <input
              className="finance-input mt-3 w-full"
              id="rule-hours"
              required
              type="number"
              min="1"
              max="168"
              step="1"
              value={hours}
              onChange={(event) => setHours(Number(event.target.value))}
            />
          </label>
          <div className="flex items-center justify-between gap-3 border-t border-border pt-5">
            <p className="text-xs text-muted-foreground">
              {dirty ? "Есть несохранённые изменения" : "Правила сохранены"}
            </p>
            <Button type="submit" size="sm" loading={pending} disabled={!dirty}>
              <Check className="size-3.5" />
              Сохранить
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
