import type { Brand, BookingStatus } from "./types";

export const DEFAULT_PROFILE = "dvizh";
const PROFILE_PATTERN = /^[a-z0-9-]{1,40}$/;

export function profileFromUrl(url: URL) {
  const value = url.searchParams.get("profile");
  return value && PROFILE_PATTERN.test(value) ? value : DEFAULT_PROFILE;
}

export function withProfile(path: string, profileId: string) {
  return profileId === DEFAULT_PROFILE
    ? path
    : `${path}?profile=${encodeURIComponent(profileId)}`;
}

const rub = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});

export function money(kopecks: number) {
  return rub.format(kopecks / 100);
}

// Мероприятия проходят во Владивостоке: время показываем по месту события.
const eventDate = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Vladivostok",
});

export function date(value: string) {
  return eventDate.format(new Date(value));
}

const fonts: Record<Brand["theme"]["displayFont"], string> = {
  unbounded: '"Unbounded Variable", sans-serif',
  lora: '"Lora Variable", serif',
};

export function themeStyle(theme: Brand["theme"]) {
  return {
    "--primary": theme.primary,
    "--radius": theme.radius,
    "--brand-display": fonts[theme.displayFont],
  } as React.CSSProperties;
}

export const bookingStatusLabels: Record<BookingStatus, string> = {
  awaiting_payment: "Ждёт оплаты",
  needs_check: "Нужна сверка",
  paid: "Оплачена",
  canceled: "Отменена",
  expired: "Резерв истёк",
};

export function seatsLabel(count: number) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} место`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14))
    return `${count} места`;
  return `${count} мест`;
}
