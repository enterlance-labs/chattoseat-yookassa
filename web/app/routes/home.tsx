import { useRevalidator, useRouteLoaderData } from "react-router";
import type { Route } from "./+types/home";
import type { loader as rootLoader } from "~/root";
import { EventGrid } from "~/components/catalogue";
import { Button, EmptyState, PageHeading } from "~/components/ui";
import type { Catalog } from "~/lib/types";

export const meta: Route.MetaFunction = ({ matches }) => {
  const root = matches.find((match) => match?.id === "root")?.loaderData as
    | { catalog: Catalog | null }
    | undefined;
  const brand = root?.catalog?.profile.brand;
  return [
    { title: brand ? `${brand.name} — мероприятия` : "chattoseat-yookassa" },
    { name: "description", content: brand?.tagline ?? "Запись на мероприятия через чат." },
  ];
};

export default function Home() {
  const root = useRouteLoaderData<typeof rootLoader>("root")!;
  const revalidator = useRevalidator();
  if (!root.catalog)
    return (
      <div className="site-container pb-16">
        <EmptyState title="Каталог временно недоступен" error>
          <p>{root.error}</p>
          <Button
            onClick={() => revalidator.revalidate()}
            loading={revalidator.state === "loading"}
          >
            Попробовать снова
          </Button>
        </EmptyState>
      </div>
    );
  const { profile, events } = root.catalog;
  return (
    <div className="site-container pb-16">
      <PageHeading title={profile.brand.name}>
        <p>{profile.brand.tagline}</p>
      </PageHeading>
      {events.length ? (
        <EventGrid events={events} />
      ) : (
        <EmptyState title="Сейчас нет мероприятий" />
      )}
    </div>
  );
}
