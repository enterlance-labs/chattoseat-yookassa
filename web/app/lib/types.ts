export interface ProfileSummary {
  id: string;
  name: string;
}

export interface Brand {
  name: string;
  tagline: string;
  logoUrl: string;
  theme: {
    primary: string;
    displayFont: "unbounded" | "lora";
    radius: string;
  };
}

export interface PublicProfile {
  id: string;
  brand: Brand;
  policy: {
    holdMinutes: number;
    refund: { untilHoursBefore: number; percent: number };
  };
}

export interface CatalogEvent {
  id: string;
  title: string;
  startsAt: string;
  venue: string;
  summary: string;
  priceKopecks: number;
  capacity: number;
  seatsLeft: number;
}

export interface Catalog {
  profile: PublicProfile;
  events: CatalogEvent[];
}

export type BookingStatus =
  | "awaiting_payment"
  | "needs_check"
  | "paid"
  | "canceled"
  | "expired";

export interface AdminBooking {
  id: string;
  eventId: string;
  eventTitle: string;
  seats: number;
  amountKopecks: number;
  status: BookingStatus;
  paymentId: string | null;
  paymentUrl: string | null;
  paymentStatus: string | null;
  holdUntil: string | null;
  createdAt: string;
}

export interface AdminEventSummary {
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

export interface AdminBookings {
  profile: ProfileSummary;
  events: AdminEventSummary[];
  bookings: AdminBooking[];
}

export interface ChatToolTrace {
  tool: string;
  label: string;
  mcpAction?: string;
  ok: boolean;
}

export interface ChatBookingCard {
  id: string;
  profileId: string;
  eventId: string;
  eventTitle: string;
  seats: number;
  amountKopecks: number;
  status: BookingStatus;
  paymentId: string | null;
  paymentUrl: string | null;
  paymentStatus: string | null;
  holdUntil: string | null;
  createdAt: string;
  syncError?: string;
}

export interface ChatApiResponse {
  reply: string;
  model: string;
  bookings: ChatBookingCard[];
  toolTrace: ChatToolTrace[];
}
