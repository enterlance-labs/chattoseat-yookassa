import { BookingRecord, summarize } from './booking-summary';

const now = new Date('2026-12-10T00:00:00Z');
const event = {
  id: 'e1',
  title: 'Event',
  startsAt: '2026-12-12T10:00:00+10:00',
  venue: 'Venue',
  summary: 'Summary',
  priceKopecks: 10000,
  capacity: 10,
};
const booking = (patch: Partial<BookingRecord>): BookingRecord => ({
  id: 'b',
  eventId: 'e1',
  seats: 1,
  amountKopecks: 10000,
  status: 'awaiting_payment',
  paymentId: null,
  paymentUrl: null,
  paymentStatus: null,
  holdUntil: new Date('2026-12-10T00:30:00Z'),
  createdAt: now,
  ...patch,
});

describe('summarize', () => {
  it('returns zero counters for an empty database', () => {
    expect(summarize([event], [], now)[0]).toMatchObject({
      seatsLeft: 10,
      bookings: 0,
      paidBookings: 0,
    });
  });

  it('counts paid seats separately and releases expired holds', () => {
    const [summary] = summarize(
      [event],
      [
        booking({ seats: 2, status: 'paid' }),
        booking({ seats: 1 }),
        booking({ seats: 3, holdUntil: new Date('2026-12-09T23:00:00Z') }),
        booking({ seats: 4, status: 'canceled' }),
        booking({ seats: 1, eventId: 'other' }),
      ],
      now,
    );
    expect(summary).toMatchObject({
      seatsLeft: 7,
      bookings: 2,
      bookedSeats: 3,
      paidBookings: 1,
      paidSeats: 2,
    });
  });

  it('keeps seats of a booking whose payment result is unknown', () => {
    const [summary] = summarize(
      [event],
      [booking({ seats: 2, status: 'needs_check', holdUntil: null })],
      now,
    );
    expect(summary.seatsLeft).toBe(8);
  });
});
