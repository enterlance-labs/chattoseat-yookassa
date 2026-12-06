import { describe, expect, it } from "vitest";
import { filterOrders, money } from "~/lib/finance";
import { sectionUrl } from "~/lib/dashboard-context";
import type { FinanceOrder } from "~/lib/finance.types";
const order = (fields: Partial<FinanceOrder>): FinanceOrder => ({
  id: "one",
  number: "PP-101",
  profileId: "dvizh",
  orderKey: "101",
  customer: { name: "Анна Смирнова", email: "anna@example.test" },
  description: "Худи",
  items: [],
  amountKopecks: 500000,
  createdAt: "2026-12-05T15:00:00Z",
  status: "canceled",
  method: "bank_card",
  paymentId: "pay-one",
  refundKopecks: 0,
  signal: "lost",
  evidence: "",
  source: "demo",
  ...fields,
});
describe("finance filters", () => {
  it("keeps later-paid cancellations out of the lost filter", () => {
    const orders = [order({}), order({ id: "two", signal: "retry_paid" })];
    expect(filterOrders(orders, "lost", "").map((row) => row.id)).toEqual([
      "one",
    ]);
    expect(filterOrders(orders, "canceled", "")).toHaveLength(2);
    expect(
      filterOrders(
        [
          order({ signal: "retry_paid" }),
          order({ id: "paid", status: "succeeded", signal: "retry_paid" }),
        ],
        "retry_paid",
        "",
      ).map((row) => row.id),
    ).toEqual(["one"]);
  });
  it("uses Vladivostok time for the 00:00–06:00 night boundary", () => {
    const orders = [
      order({ id: "midnight", createdAt: "2026-12-05T14:00:00Z" }),
      order({ id: "before-six", createdAt: "2026-12-05T19:59:59Z" }),
      order({ id: "six", createdAt: "2026-12-05T20:00:00Z" }),
    ];
    expect(
      filterOrders(orders, "all", "", "all", true).map((row) => row.id),
    ).toEqual(["midnight", "before-six"]);
  });
  it("combines case-insensitive customer search and payment method", () => {
    expect(
      filterOrders([order({})], "all", "  СМирнова ", "bank_card"),
    ).toHaveLength(1);
    expect(filterOrders([order({})], "all", "СМирнова", "sbp")).toHaveLength(0);
  });
  it("preserves monetary cents and profile navigation", () => {
    expect(money(50050).replace(/\s/g, " ")).toBe("500,50 ₽");
    expect(sectionUrl("studio", "orders", "lost")).toBe(
      "/admin/orders?profile=studio&filter=lost",
    );
  });
});
