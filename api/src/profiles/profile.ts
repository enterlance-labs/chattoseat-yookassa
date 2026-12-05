export const PROFILE_ID_PATTERN = /^[a-z0-9-]{1,40}$/;
const DISPLAY_FONTS = ['unbounded', 'lora'] as const;

export interface ProfileEvent {
  id: string;
  title: string;
  startsAt: string;
  venue: string;
  summary: string;
  priceKopecks: number;
  capacity: number;
}

export interface Profile {
  id: string;
  brand: {
    name: string;
    tagline: string;
    logoUrl: string;
    theme: {
      primary: string;
      displayFont: (typeof DISPLAY_FONTS)[number];
      radius: string;
    };
  };
  payment: {
    mcpTokenEnv: string;
    gatewayId: string | null;
    descriptionTemplate: string;
    holdMinutes: number;
    refund: { untilHoursBefore: number; percent: number };
  };
  events: ProfileEvent[];
}

type Json = Record<string, unknown>;

function object(value: unknown, path: string): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error(`${path}: ожидается объект`);
  return value as Json;
}

function text(value: unknown, path: string, pattern?: RegExp): string {
  if (typeof value !== 'string' || !value.trim())
    throw new Error(`${path}: ожидается непустая строка`);
  if (pattern && !pattern.test(value))
    throw new Error(`${path}: неверный формат`);
  return value;
}

function integer(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max)
    throw new Error(`${path}: ожидается целое число от ${min} до ${max}`);
  return value;
}

// Конфигурация профиля приходит из файла, а не из кода: ошибки должны
// останавливать запуск с понятным путём к полю, а не всплывать в чате.
export function parseProfile(input: unknown, source: string): Profile {
  const root = object(input, source);
  const brand = object(root.brand, `${source}.brand`);
  const theme = object(brand.theme, `${source}.brand.theme`);
  const payment = object(root.payment, `${source}.payment`);
  const refund = object(payment.refund, `${source}.payment.refund`);
  if (!Array.isArray(root.events) || root.events.length === 0)
    throw new Error(`${source}.events: нужен хотя бы один элемент`);

  const font = text(theme.displayFont, `${source}.brand.theme.displayFont`);
  if (!DISPLAY_FONTS.includes(font as Profile['brand']['theme']['displayFont']))
    throw new Error(`${source}.brand.theme.displayFont: допустимо ${DISPLAY_FONTS.join(', ')}`);
  const template = text(payment.descriptionTemplate, `${source}.payment.descriptionTemplate`);
  if (!template.includes('{bookingId}'))
    throw new Error(`${source}.payment.descriptionTemplate: нужен {bookingId} для сверки платежей`);

  const ids = new Set<string>();
  const events = root.events.map((item, index) => {
    const path = `${source}.events[${index}]`;
    const event = object(item, path);
    const id = text(event.id, `${path}.id`, PROFILE_ID_PATTERN);
    if (ids.has(id)) throw new Error(`${path}.id: повторяется ${id}`);
    ids.add(id);
    const startsAt = text(event.startsAt, `${path}.startsAt`);
    if (Number.isNaN(Date.parse(startsAt)))
      throw new Error(`${path}.startsAt: ожидается дата ISO 8601`);
    return {
      id,
      title: text(event.title, `${path}.title`),
      startsAt,
      venue: text(event.venue, `${path}.venue`),
      summary: text(event.summary, `${path}.summary`),
      priceKopecks: integer(event.priceKopecks, `${path}.priceKopecks`, 100, 100_000_000),
      capacity: integer(event.capacity, `${path}.capacity`, 1, 10_000),
    };
  });

  return {
    id: text(root.id, `${source}.id`, PROFILE_ID_PATTERN),
    brand: {
      name: text(brand.name, `${source}.brand.name`),
      tagline: text(brand.tagline, `${source}.brand.tagline`),
      logoUrl: text(brand.logoUrl, `${source}.brand.logoUrl`, /^\/[\w./-]+$/),
      theme: {
        primary: text(theme.primary, `${source}.brand.theme.primary`, /^#[0-9a-f]{6}$/i),
        displayFont: font as Profile['brand']['theme']['displayFont'],
        radius: text(theme.radius, `${source}.brand.theme.radius`, /^\d+(\.\d+)?rem$/),
      },
    },
    payment: {
      mcpTokenEnv: text(payment.mcpTokenEnv, `${source}.payment.mcpTokenEnv`, /^[A-Z][A-Z0-9_]*$/),
      gatewayId:
        payment.gatewayId === null || payment.gatewayId === undefined
          ? null
          : text(payment.gatewayId, `${source}.payment.gatewayId`),
      descriptionTemplate: template,
      holdMinutes: integer(payment.holdMinutes, `${source}.payment.holdMinutes`, 5, 1440),
      refund: {
        untilHoursBefore: integer(refund.untilHoursBefore, `${source}.payment.refund.untilHoursBefore`, 0, 720),
        percent: integer(refund.percent, `${source}.payment.refund.percent`, 0, 100),
      },
    },
    events,
  };
}
