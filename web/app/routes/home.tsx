import { FinanceOverview } from "~/components/finance-overview";
export const meta = () => [
  { title: "Обзор — PayPulse MCP" },
  {
    name: "description",
    content:
      "ИИ-финконтролёр: найдите потерянные оплаты, проверьте дубли и верните выручку.",
  },
];
export default function Home() {
  return <FinanceOverview />;
}
