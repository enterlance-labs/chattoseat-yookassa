import { Controller, Get, Query } from '@nestjs/common';
import { ProfilesService } from '../profiles/profiles.service';
import { ProfileQuery } from '../profiles/profile-query.dto';
import { BookingsService } from './bookings.service';
import { summarize } from './booking-summary';

// Для локального демо /admin открыт без авторизации, см. CLAUDE.md.
@Controller('admin/bookings')
export class AdminBookingsController {
  constructor(
    private readonly profiles: ProfilesService,
    private readonly bookings: BookingsService,
  ) {}

  @Get()
  async list(@Query() { profileId }: ProfileQuery) {
    const profile = this.profiles.get(profileId);
    const bookings = await this.bookings.forProfile(profile.id);
    const titles = new Map(profile.events.map((event) => [event.id, event.title]));
    return {
      profile: { id: profile.id, name: profile.brand.name },
      events: summarize(profile.events, bookings, new Date()),
      bookings: bookings.map((booking) => ({
        ...booking,
        eventTitle: titles.get(booking.eventId) ?? booking.eventId,
      })),
    };
  }
}
