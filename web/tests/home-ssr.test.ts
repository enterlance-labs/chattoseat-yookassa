import { createElement } from "react";
import { renderToString } from "react-dom/server";
import {
  createStaticHandler,
  createStaticRouter,
  StaticRouterProvider,
} from "react-router";
import { expect, it, vi } from "vitest";
import Home from "~/routes/home";
import Admin from "~/routes/admin";
import { DashboardShell } from "~/components/dashboard-shell";
import { snapshot } from "./finance-fixtures";
vi.mock("~/lib/chat.client", () => ({ loadProfileChat: undefined }));
async function visit(path: string) {
  const routes = [
    {
      id: "root",
      path: "/",
      Component: () =>
        createElement(DashboardShell, { initialSnapshot: snapshot }),
      loader: () => ({}),
      children: [
        { index: true as const, Component: Home },
        { path: "admin/:section?", Component: Admin },
      ],
    },
  ];
  const { query, dataRoutes } = createStaticHandler(routes);
  const context = await query(new Request(`http://localhost${path}`));
  if (context instanceof Response) throw new Error("Unexpected redirect");
  return renderToString(
    createElement(StaticRouterProvider, {
      router: createStaticRouter(dataRoutes, context),
      context,
    }),
  );
}
it("serves the showroom directly with no login and keeps the chat launcher SSR safe", async () => {
  const html = await visit("/");
  expect(html).toContain("DVIZH STORE");
  expect(html).toContain("Потерянные оплаты");
  expect(html).toContain("Спросить ассистента");
  expect(html).not.toContain("Миш");
  expect(html).not.toContain("<textarea");
  expect(html).not.toContain("Мероприятия");
  expect(html).not.toContain("Войти");
});
it("opens the orders page on a direct /admin visit without an auth redirect", async () => {
  const html = await visit("/admin/orders?profile=dvizh");
  expect(html).toContain("Заказы");
  expect(html).toContain("Заказы не найдены");
  expect(html).toContain("Сбросить фильтры");
});

it("serves per-shop settings with a blank password field for the MCP token", async () => {
  const html = await visit("/admin/settings?profile=dvizh");
  expect(html).toContain("Настройки магазина");
  expect(html).toContain("Название магазина");
  expect(html).toContain("MCP-токен");
  expect(html).toContain('type="password"');
  expect(html).toContain('name="mcpToken"');
  expect(html).toContain('value=""');
  expect(html).toContain("Правила дожима");
});
