import type { ProfileEvent } from '../profiles/profile';

export type BookingStatus =
  | 'awaiting_payment'
  | 'needs_check'
  | 'paid'
  | 'canceled'
  | 'expired';

export interface BookingRecord {
  id: string;
  eventId: string;
  seats: number;
  amountKopecks: number;
  status: BookingStatus;
  paymentId: string | null;
  paymentUrl: string | null;
  paymentStatus: string | null;
  holdUntil: Date | null;
  createdAt: Date;
}

// Место занято, пока бронь оплачена, ждёт сверки или её резерв не истёк.
// needs_check держит места: платёж мог создаться, и клиент может его оплатить.
export function holdsSeats(booking: BookingRecord, now: Date): boolean {
  if (booking.status === 'paid' || booking.status === 'needs_check') return true;
  if (booking.status !== 'awaiting_payment') return false;
  return booking.holdUntil === null || booking.holdUntil.getTime() > now.getTime();
}

export interface EventSummary {
  eventId: string;
  title: string;
  startsAt: string;
  capacity: number;
  seatsLeft: number;
  bookings: number;
  bookedSeats: number;
  paidBookings: number;
  paidSeats: number;
}

export function summarize(
  events: ProfileEvent[],
  bookings: BookingRecord[],
  now: Date,
): EventSummary[] {
  return events.map((event) => {
    const own = bookings.filter((booking) => booking.eventId === event.id);
    const holding = own.filter((booking) => holdsSeats(booking, now));
    const paid = own.filter((booking) => booking.status === 'paid');
    const heldSeats = holding.reduce((sum, booking) => sum + booking.seats, 0);
    return {
      eventId: event.id,
      title: event.title,
      startsAt: event.startsAt,
      capacity: event.capacity,
      seatsLeft: Math.max(0, event.capacity - heldSeats),
      bookings: holding.length,
      bookedSeats: heldSeats,
      paidBookings: paid.length,
      paidSeats: paid.reduce((sum, booking) => sum + booking.seats, 0),
    };
  });
}
