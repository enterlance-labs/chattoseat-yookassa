import { Controller, Get, Query } from '@nestjs/common';
import { BookingsService } from '../bookings/bookings.service';
import { summarize } from '../bookings/booking-summary';
import { ProfilesService } from '../profiles/profiles.service';
import { ProfileQuery } from '../profiles/profile-query.dto';

@Controller()
export class CatalogController {
  constructor(
    private readonly profiles: ProfilesService,
    private readonly bookings: BookingsService,
  ) {}

  @Get('profiles')
  list() {
    return this.profiles.list().map((profile) => ({
      id: profile.id,
      name: profile.brand.name,
    }));
  }

  // Платёжные настройки (имя переменной с токеном, gateway_id) наружу не отдаются.
  @Get('events')
  async events(@Query() { profileId }: ProfileQuery) {
    const profile = this.profiles.get(profileId);
    const seats = summarize(
      profile.events,
      await this.bookings.forProfile(profile.id),
      new Date(),
    );
    return {
      profile: {
        id: profile.id,
        brand: profile.brand,
        policy: {
          holdMinutes: profile.payment.holdMinutes,
          refund: profile.payment.refund,
        },
      },
      events: profile.events.map((event, index) => ({
        ...event,
        seatsLeft: seats[index].seatsLeft,
      })),
    };
  }
}
