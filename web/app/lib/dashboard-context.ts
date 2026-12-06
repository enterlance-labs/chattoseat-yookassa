import { useOutletContext } from "react-router";
import type { FinanceAction, FinanceSnapshot } from "./finance.types";
export interface DashboardContext {
  snapshot: FinanceSnapshot;
  setSnapshot: (snapshot: FinanceSnapshot) => void;
  ask: (text?: string) => void;
  showOrder: (id: string) => void;
  prepareInvoices: (ids: string[]) => void;
  showInvoice: (id: string) => void;
  showRefund: (id: string) => void;
  act: (action: FinanceAction) => Promise<FinanceSnapshot>;
  pending: boolean;
}
export function useDashboard() {
  return useOutletContext<DashboardContext>();
}
export function sectionUrl(profile: string, section = "", filter?: string) {
  const search = new URLSearchParams({ profile });
  if (filter) search.set("filter", filter);
  return `${section ? `/admin/${section}` : "/admin"}?${search}`;
}
