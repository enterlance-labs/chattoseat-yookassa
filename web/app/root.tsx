import {
  Links,
  Meta,
  Scripts,
  ScrollRestoration,
  data,
  isRouteErrorResponse,
  useLoaderData,
  useRevalidator,
  useRouteError,
} from "react-router";
import type { Route } from "./+types/root";
import { DashboardShell } from "~/components/dashboard-shell";
import { Button } from "~/components/ui/button";
import { ApiError, serverApi } from "~/lib/api.server";
import type { FinanceSnapshot } from "~/lib/finance.types";
import "./app.css";

export const links: Route.LinksFunction = () => [
  { rel: "icon", type: "image/svg+xml", href: "/icon.svg" },
  {
    rel: "preload",
    href: "/fonts/open-runde/OpenRunde-Regular.woff2",
    as: "font",
    type: "font/woff2",
    crossOrigin: "anonymous",
  },
  {
    rel: "preload",
    href: "/fonts/open-runde/OpenRunde-Semibold.woff2",
    as: "font",
    type: "font/woff2",
    crossOrigin: "anonymous",
  },
];

export async function loader({ request }: Route.LoaderArgs) {
  const profileId = new URL(request.url).searchParams.get("profile") || "dvizh";
  try {
    const snapshot = await serverApi<FinanceSnapshot>(
      `/finance?profileId=${encodeURIComponent(profileId)}`,
    );
    return data(
      { snapshot, error: null },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404)
      throw new Response(error.message, { status: 404 });
    return data(
      {
        snapshot: null,
        error: error instanceof Error ? error.message : "Сервис недоступен",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
}

export function headers() {
  return { "Cache-Control": "private, no-store" };
}

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        <meta name="referrer" content="no-referrer" />
        <Meta />
        <Links />
      </head>
      <body>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-lg focus:bg-background focus:p-4"
        >
          К содержимому
        </a>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  const { snapshot, error } = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  if (!snapshot)
    return (
      <main
        id="main"
        className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-4 p-6"
      >
        <span className="font-semibold">PayPulse MCP</span>
        <h1 className="text-2xl font-semibold">Не удалось загрузить магазин</h1>
        <p className="text-sm text-muted-foreground">{error}</p>
        <Button
          className="self-start"
          loading={revalidator.state === "loading"}
          onClick={() => revalidator.revalidate()}
        >
          Попробовать снова
        </Button>
      </main>
    );
  return (
    <DashboardShell key={snapshot.profile.id} initialSnapshot={snapshot} />
  );
}

export function ErrorBoundary() {
  const error = useRouteError();
  const missing = isRouteErrorResponse(error) && error.status === 404;
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-semibold">
        {missing
          ? "Страница или профиль не найдены"
          : "Не удалось открыть PayPulse"}
      </h1>
      <p className="text-muted-foreground">
        {missing
          ? "Выберите один из демонстрационных магазинов."
          : "Обновите страницу и попробуйте ещё раз."}
      </p>
      <a className="text-sm underline underline-offset-4" href="/">
        Открыть демомагазин
      </a>
    </main>
  );
}
