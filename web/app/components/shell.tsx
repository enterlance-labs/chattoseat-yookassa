import { Link, NavLink, useLocation, useRouteLoaderData } from "react-router";
import type { loader } from "~/root";
import { withProfile } from "~/lib/format";
import { cn } from "~/lib/utils";

export function BrandLogo({ url, className }: { url: string; className?: string }) {
  const mask = `url(${url}) center / contain no-repeat`;
  return (
    <span
      aria-hidden="true"
      className={cn("block bg-foreground", className)}
      style={{ mask, WebkitMask: mask }}
    />
  );
}

export function Header() {
  const data = useRouteLoaderData<typeof loader>("root");
  const location = useLocation();
  const profileId = data?.catalog?.profile.id ?? data?.profileId ?? "dvizh";
  const brand = data?.catalog?.profile.brand;
  const navigation = [
    { to: "/", title: "Мероприятия" },
    { to: "/admin", title: "Админка" },
  ];
  return (
    <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur">
      <div className="site-container flex flex-wrap items-center gap-x-6 gap-y-3 py-4">
        <Link
          to={withProfile("/", profileId)}
          className="flex items-center gap-3"
          aria-label={brand ? `${brand.name} — мероприятия` : "Мероприятия"}
        >
          {brand && <BrandLogo url={brand.logoUrl} className="h-9 w-11" />}
          <span className="font-display text-lg">{brand?.name ?? "chattoseat-yookassa"}</span>
        </Link>
        <nav aria-label="Основная навигация" className="flex items-center gap-1">
          {navigation.map((item) => (
            <NavLink
              key={item.to}
              to={withProfile(item.to, profileId)}
              end
              className={({ isActive }) =>
                cn(
                  "inline-flex min-h-10 items-center rounded-full px-4 text-sm hover:bg-muted",
                  isActive ? "text-foreground" : "text-muted-foreground",
                )
              }
            >
              {item.title}
            </NavLink>
          ))}
        </nav>
        {data && data.profiles.length > 1 && (
          <nav
            aria-label="Профиль клиента"
            className="ml-auto flex items-center gap-1 rounded-full bg-muted p-1"
          >
            {data.profiles.map((profile) => (
              <Link
                key={profile.id}
                to={withProfile(location.pathname, profile.id)}
                aria-current={profile.id === profileId ? "true" : undefined}
                className={cn(
                  "inline-flex min-h-9 items-center rounded-full px-4 text-sm transition-colors",
                  profile.id === profileId
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {profile.name}
              </Link>
            ))}
          </nav>
        )}
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="site-container py-10 text-sm text-muted-foreground">
      Демо для хакатона «Агентизация платежей с MCP ЮKassa». Платежи идут через
      тестовый магазин.
    </footer>
  );
}
