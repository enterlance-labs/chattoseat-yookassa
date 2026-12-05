import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ProfileQuery } from '../profiles/profile-query.dto';
import { BookingsService } from './bookings.service';
import { CreateBookingDto } from './create-booking.dto';

@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  // Вызывается только после явного подтверждения клиента в чате.
  @Post()
  create(@Body() input: CreateBookingDto) {
    return this.bookings.create(input);
  }

  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) id: string, @Query() { profileId }: ProfileQuery) {
    return this.bookings.get(profileId, id);
  }
}
