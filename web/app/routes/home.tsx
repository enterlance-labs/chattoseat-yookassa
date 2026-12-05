import { useCallback, useRef, useState } from "react";
import { useRevalidator, useRouteLoaderData } from "react-router";
import type { Route } from "./+types/home";
import type { loader as rootLoader } from "~/root";
import { EventGrid } from "~/components/catalogue";
import { ChatPanel } from "~/components/chat-panel";
import { Button, EmptyState, PageHeading } from "~/components/ui";
import type { Catalog, CatalogEvent } from "~/lib/types";

export const meta: Route.MetaFunction = ({ matches }) => {
  const root = matches.find((match) => match?.id === "root")?.loaderData as
    | { catalog: Catalog | null }
    | undefined;
  const brand = root?.catalog?.profile.brand;
  return [
    { title: brand ? `${brand.name} — мероприятия` : "chattoseat-yookassa" },
    {
      name: "description",
      content: brand?.tagline ?? "Запись на мероприятия через чат.",
    },
  ];
};

export default function Home() {
  const root = useRouteLoaderData<typeof rootLoader>("root")!;
  const revalidator = useRevalidator();
  const [selectedPrompt, setSelectedPrompt] = useState<{
    id: number;
    text: string;
  } | null>(null);
  const promptSeq = useRef(0);
  const chatWrapRef = useRef<HTMLDivElement>(null);

  const handleSelectEvent = useCallback((event: CatalogEvent) => {
    promptSeq.current += 1;
    setSelectedPrompt({
      id: promptSeq.current,
      text: `Хочу записаться на «${event.title}». Подскажи стоимость и сколько мест свободно.`,
    });
    chatWrapRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, []);

  const handleBookingsChanged = useCallback(() => {
    void revalidator.revalidate();
  }, [revalidator]);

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
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_28rem]">
        <div>
          {events.length ? (
            <EventGrid events={events} onSelectEvent={handleSelectEvent} />
          ) : (
            <EmptyState title="Сейчас нет мероприятий" />
          )}
        </div>
        <div ref={chatWrapRef}>
          <ChatPanel
            profile={profile}
            publicApiUrl={root.publicApiUrl}
            externalPrompt={selectedPrompt}
            onBookingsChanged={handleBookingsChanged}
          />
        </div>
      </div>
    </div>
  );
}
