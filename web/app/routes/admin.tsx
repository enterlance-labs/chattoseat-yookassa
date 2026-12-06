import { useParams } from "react-router";
import { FinanceOverview } from "~/components/finance-overview";
import {
  FinanceOrders,
  FinanceInvoices,
  FinanceRefunds,
  FinanceSettings,
} from "~/components/finance-pages";
export const meta = () => [
  { title: "Панель управления — PayPulse MCP" },
  { name: "robots", content: "noindex, nofollow" },
];
export default function Admin() {
  const { section } = useParams();
  if (!section) return <FinanceOverview />;
  if (section === "orders") return <FinanceOrders />;
  if (section === "invoices") return <FinanceInvoices />;
  if (section === "refunds") return <FinanceRefunds />;
  if (section === "settings") return <FinanceSettings />;
  throw new Response("Раздел не найден", { status: 404 });
}
