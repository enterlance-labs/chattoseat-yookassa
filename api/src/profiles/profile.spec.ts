import { resolve } from 'node:path';
import { parseProfile } from './profile';
import { loadProfiles } from './profiles.service';

const valid = () => ({
  id: 'demo',
  brand: {
    name: 'Demo',
    tagline: 'Tagline',
    logoUrl: '/brands/demo.svg',
    theme: { primary: '#112233', displayFont: 'unbounded', radius: '0.5rem' },
  },
  payment: {
    mcpTokenEnv: 'YOOKASSA_MCP_TOKEN_DEMO',
    gatewayId: null,
    descriptionTemplate: 'Demo {event} {bookingId}',
    holdMinutes: 15,
    refund: { untilHoursBefore: 24, percent: 100 },
  },
  events: [
    {
      id: 'demo-1',
      title: 'Event',
      startsAt: '2026-12-12T10:00:00+10:00',
      venue: 'Venue',
      summary: 'Summary',
      priceKopecks: 10000,
      capacity: 5,
    },
  ],
});

describe('parseProfile', () => {
  it('accepts a valid profile', () => {
    expect(parseProfile(valid(), 'demo.json').events[0].capacity).toBe(5);
  });

  it('rejects duplicate event ids', () => {
    const input = valid();
    input.events.push({ ...input.events[0] });
    expect(() => parseProfile(input, 'demo.json')).toThrow('повторяется demo-1');
  });

  it('requires bookingId in the payment description for reconciliation', () => {
    const input = valid();
    input.payment.descriptionTemplate = 'Demo {event}';
    expect(() => parseProfile(input, 'demo.json')).toThrow('{bookingId}');
  });

  it('rejects a fractional price', () => {
    const input = valid();
    input.events[0].priceKopecks = 100.5;
    expect(() => parseProfile(input, 'demo.json')).toThrow('priceKopecks');
  });
});

describe('bundled profiles', () => {
  it('load both demo clients', () => {
    const profiles = loadProfiles(resolve(__dirname, '../../profiles'));
    expect([...profiles.keys()]).toEqual(['dvizh', 'studio']);
  });
});
