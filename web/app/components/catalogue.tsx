import { MessageCircle } from "lucide-react";
import type { CatalogEvent } from "~/lib/types";
import { date, money, seatsLabel } from "~/lib/format";
import { Button } from "./ui";
import { Badge } from "./ui/badge";

function EventCard({
  event,
  onSelect,
}: {
  event: CatalogEvent;
  onSelect?: (event: CatalogEvent) => void;
}) {
  const soldOut = event.seatsLeft === 0;
  return (
    <article className="flex flex-col rounded-3xl bg-card p-6">
      <p className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
        {date(event.startsAt)}
        <Badge variant={soldOut ? "destructive" : "soft"}>
          {soldOut ? "Мест нет" : `Свободно ${seatsLabel(event.seatsLeft)}`}
        </Badge>
      </p>
      <h3 className="mt-3 font-display text-xl">{event.title}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{event.venue}</p>
      <p className="mt-4 grow leading-relaxed">{event.summary}</p>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <p className="font-medium">{money(event.priceKopecks)} за место</p>
        <Button disabled={soldOut} onClick={() => onSelect?.(event)}>
          <MessageCircle aria-hidden="true" />
          Записаться
        </Button>
      </div>
    </article>
  );
}

export function EventGrid({
  events,
  onSelectEvent,
}: {
  events: CatalogEvent[];
  onSelectEvent?: (event: CatalogEvent) => void;
}) {
  return (
    <div className="grid gap-6 md:grid-cols-2">
      {events.map((event) => (
        <EventCard key={event.id} event={event} onSelect={onSelectEvent} />
      ))}
    </div>
  );
}
