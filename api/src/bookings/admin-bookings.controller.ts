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

  // Статусы неоплаченных броней сверяются через get_payment тем же методом,
  // что и в клиентском сценарии: в счётчик оплат попадает только succeeded.
  @Get()
  async list(@Query() { profileId }: ProfileQuery) {
    const profile = this.profiles.get(profileId);
    const bookings = await this.bookings.syncOpen(
      profile,
      await this.bookings.forProfile(profile.id),
    );
    return {
      profile: { id: profile.id, name: profile.brand.name },
      events: summarize(profile.events, bookings, new Date()),
      bookings: bookings.map((booking) => this.bookings.view(profile, booking)),
    };
  }
}
