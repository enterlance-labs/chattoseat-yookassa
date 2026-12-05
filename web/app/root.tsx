import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  isRouteErrorResponse,
  useRouteError,
  useRouteLoaderData,
  data,
} from "react-router";
import type { Route } from "./+types/root";
import { Header, Footer } from "~/components/shell";
import { ButtonLink, PageHeading } from "~/components/ui";
import { ApiError, serverApi } from "~/lib/api.server";
import { profileFromUrl, themeStyle } from "~/lib/format";
import type { Catalog, ProfileSummary } from "~/lib/types";
import "./app.css";

export const links: Route.LinksFunction = () => [
  { rel: "icon", type: "image/svg+xml", href: "/icon.svg", sizes: "any" },
];

export async function loader({ request }: Route.LoaderArgs) {
  const profileId = profileFromUrl(new URL(request.url));
  const publicApiUrl =
    process.env.PUBLIC_API_URL?.trim().replace(/\/+$/, "") ?? "";
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const [profiles, catalog] = await Promise.all([
      serverApi<ProfileSummary[]>("/profiles"),
      serverApi<Catalog>(`/events?profileId=${encodeURIComponent(profileId)}`),
    ]);
    return data(
      { profileId, profiles, catalog, publicApiUrl, error: null },
      { headers },
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404)
      throw new Response(error.message, { status: 404 });
    return data(
      {
        profileId,
        profiles: [] as ProfileSummary[],
        catalog: null,
        publicApiUrl,
        error: error instanceof Error ? error.message : "API недоступен.",
      },
      { headers },
    );
  }
}

export function headers() {
  return { "Cache-Control": "private, no-store" };
}

export function Layout({ children }: { children: React.ReactNode }) {
  const root = useRouteLoaderData<typeof loader>("root");
  const theme = root?.catalog?.profile.brand.theme;
  return (
    <html lang="ru" style={theme ? themeStyle(theme) : undefined}>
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
          className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:bg-background focus:p-4"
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
  return (
    <>
      <Header />
      <main id="main" className="min-h-96">
        <Outlet />
      </main>
      <Footer />
    </>
  );
}

export function ErrorBoundary() {
  const error = useRouteError();
  const status = isRouteErrorResponse(error) ? error.status : 500;
  return (
    <div className="site-container py-20">
      <PageHeading
        title={status === 404 ? "Страница не найдена" : "Страница временно недоступна"}
      >
        <p>
          {status === 404
            ? "Проверьте ссылку или профиль клиента."
            : "Попробуйте открыть страницу снова немного позже."}
        </p>
      </PageHeading>
      <ButtonLink to="/">На главную</ButtonLink>
    </div>
  );
}
