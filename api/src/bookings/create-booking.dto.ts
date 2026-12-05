import { IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { PROFILE_ID_PATTERN } from '../profiles/profile';

export const MAX_SEATS_PER_BOOKING = 20;

export class CreateBookingDto {
  @IsString()
  @Matches(PROFILE_ID_PATTERN, { message: 'profileId: неверный формат' })
  profileId!: string;

  @IsString()
  @Matches(PROFILE_ID_PATTERN, { message: 'eventId: неверный формат' })
  eventId!: string;

  @IsInt({ message: 'seats: ожидается целое число' })
  @Min(1, { message: 'seats: минимум 1' })
  @Max(MAX_SEATS_PER_BOOKING, { message: `seats: максимум ${MAX_SEATS_PER_BOOKING}` })
  seats!: number;

  // Клиент генерирует номер один раз на подтверждение и повторяет его при ретраях.
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{8,64}$/, {
    message: 'requestKey: 8–64 символа из латиницы, цифр, - и _',
  })
  requestKey!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  contact?: string;
}
