import type { FinanceSnapshot } from "~/lib/finance.types";
export const snapshot: FinanceSnapshot = {
  profile: {
    id: "dvizh",
    name: "DVIZH STORE",
    kind: "Интернет-магазин",
    initials: "DV",
    rules: {
      minAmountKopecks: 300000,
      maxDiscountPercent: 5,
      invoiceTtlHours: 24,
    },
  },
  profiles: [
    {
      id: "dvizh",
      name: "DVIZH STORE",
      kind: "Интернет-магазин",
      initials: "DV",
      rules: {
        minAmountKopecks: 300000,
        maxDiscountPercent: 5,
        invoiceTtlHours: 24,
      },
    },
    {
      id: "studio",
      name: "Практика",
      kind: "Онлайн-школа",
      initials: "ПР",
      rules: {
        minAmountKopecks: 500000,
        maxDiscountPercent: 10,
        invoiceTtlHours: 48,
      },
    },
  ],
  orders: [],
  invoices: [],
  refunds: [],
  audit: {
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
    totalCount: 0,
  },
  connection: {
    configured: false,
    mode: "demo",
    label: "Демонстрационные данные",
  },
  updatedAt: "2026-12-05T18:00:00.000Z",
};
