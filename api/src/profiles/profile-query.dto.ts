import { IsString, Matches } from 'class-validator';
import { PROFILE_ID_PATTERN } from './profile';

export class ProfileQuery {
  @IsString()
  @Matches(PROFILE_ID_PATTERN, { message: 'profileId: неверный формат' })
  profileId!: string;
}
