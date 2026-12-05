import { useLoaderData, useRevalidator } from "react-router";
import type { Route } from "./+types/admin";
import { ApiError, serverApi } from "~/lib/api.server";
import {
  bookingStatusLabels,
  date,
  money,
  profileFromUrl,
} from "~/lib/format";
import type { AdminBookings, BookingStatus } from "~/lib/types";
import { Button, EmptyState, PageHeading } from "~/components/ui";
import { Badge } from "~/components/ui/badge";

export async function loader({ request }: Route.LoaderArgs) {
  const profileId = profileFromUrl(new URL(request.url));
  try {
    const result = await serverApi<AdminBookings>(
      `/admin/bookings?profileId=${encodeURIComponent(profileId)}`,
    );
    return { result, error: null };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404)
      throw new Response(error.message, { status: 404 });
    return {
      result: null,
      error: error instanceof Error ? error.message : "API недоступен.",
    };
  }
}

export const meta: Route.MetaFunction = () => [
  { title: "Админка — брони и оплаты" },
  { name: "robots", content: "noindex, nofollow" },
];

const statusVariant: Record<BookingStatus, "soft" | "default" | "destructive" | "outline"> = {
  awaiting_payment: "soft",
  needs_check: "destructive",
  paid: "default",
  canceled: "outline",
  expired: "outline",
};

const cell = "px-4 py-3 align-top";
const headCell = `${cell} text-left font-normal text-muted-foreground`;
const numHeadCell = `${cell} text-right font-normal text-muted-foreground`;
const numCell = `${cell} text-right tabular-nums`;

export default function Admin() {
  const { result, error } = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  if (!result)
    return (
      <div className="site-container pb-16">
        <EmptyState title="Брони временно недоступны" error>
          <p>{error}</p>
          <Button
            onClick={() => revalidator.revalidate()}
            loading={revalidator.state === "loading"}
          >
            Попробовать снова
          </Button>
        </EmptyState>
      </div>
    );
  return (
    <div className="site-container space-y-12 pb-16">
      <PageHeading title="Брони и оплаты">
        <p>
          {result.profile.name}: записи из базы и статусы связанных платежей
          ЮKassa.
        </p>
      </PageHeading>

      <section aria-labelledby="admin-events">
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 id="admin-events" className="font-display text-2xl">
            По мероприятиям
          </h2>
          <Button
            variant="outline"
            onClick={() => revalidator.revalidate()}
            loading={revalidator.state === "loading"}
          >
            Обновить
          </Button>
        </div>
        <div className="overflow-x-auto rounded-2xl border">
          <table className="w-full min-w-[44rem] text-sm">
            <thead className="border-b">
              <tr>
                <th className={headCell}>Мероприятие</th>
                <th className={headCell}>Дата</th>
                <th className={numHeadCell}>Брони</th>
                <th className={numHeadCell}>Оплачено</th>
                <th className={numHeadCell}>Мест занято</th>
                <th className={numHeadCell}>Свободно</th>
              </tr>
            </thead>
            <tbody>
              {result.events.map((event) => (
                <tr key={event.eventId} className="border-b last:border-0">
                  <td className={cell}>{event.title}</td>
                  <td className={`${cell} text-muted-foreground`}>{date(event.startsAt)}</td>
                  <td className={numCell}>{event.bookings}</td>
                  <td className={numCell}>{event.paidBookings}</td>
                  <td className={numCell}>
                    {event.bookedSeats} из {event.capacity}
                  </td>
                  <td className={numCell}>{event.seatsLeft}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="admin-bookings">
        <h2 id="admin-bookings" className="mb-4 font-display text-2xl">
          Брони
        </h2>
        {result.bookings.length === 0 ? (
          <EmptyState title="Броней пока нет">
            <p>Записи появятся после подтверждения брони в клиентском чате.</p>
          </EmptyState>
        ) : (
          <div className="overflow-x-auto rounded-2xl border">
            <table className="w-full min-w-[52rem] text-sm">
              <thead className="border-b">
                <tr>
                  <th className={headCell}>Создана</th>
                  <th className={headCell}>Мероприятие</th>
                  <th className={numHeadCell}>Мест</th>
                  <th className={numHeadCell}>Сумма</th>
                  <th className={headCell}>Статус</th>
                  <th className={headCell}>Платёж ЮKassa</th>
                </tr>
              </thead>
              <tbody>
                {result.bookings.map((booking) => (
                  <tr key={booking.id} className="border-b last:border-0">
                    <td className={`${cell} text-muted-foreground`}>{date(booking.createdAt)}</td>
                    <td className={cell}>{booking.eventTitle}</td>
                    <td className={numCell}>{booking.seats}</td>
                    <td className={numCell}>
                      {money(booking.amountKopecks)}
                    </td>
                    <td className={cell}>
                      <Badge variant={statusVariant[booking.status]}>
                        {bookingStatusLabels[booking.status]}
                      </Badge>
                    </td>
                    <td className={`${cell} font-mono text-xs`}>
                      {booking.paymentId ? (
                        <>
                          {booking.paymentId}
                          <span className="block text-muted-foreground">
                            {booking.paymentStatus ?? "статус не проверен"}
                          </span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">не создан</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
