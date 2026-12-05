import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PROFILE_ID_PATTERN } from '../profiles/profile';

export class ChatMessageDto {
  @IsIn(['user', 'assistant'], { message: 'role: ожидается user или assistant' })
  role!: 'user' | 'assistant';

  @IsString({ message: 'content: ожидается строка' })
  @MinLength(1, { message: 'content: сообщение не может быть пустым' })
  @MaxLength(2000, { message: 'content: максимум 2000 символов' })
  content!: string;
}

export class ChatRequestDto {
  @IsString()
  @Matches(PROFILE_ID_PATTERN, { message: 'profileId: неверный формат' })
  profileId!: string;

  // Идентификатор диалога на клиенте: участвует в расчёте стабильного requestKey,
  // чтобы повтор подтверждения не создавал вторую бронь.
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{8,48}$/, {
    message: 'sessionId: 8–48 символов из латиницы, цифр, - и _',
  })
  sessionId!: string;

  @IsArray({ message: 'messages: ожидается массив сообщений' })
  @ArrayMinSize(1, { message: 'messages: нужно хотя бы одно сообщение' })
  @ArrayMaxSize(30, { message: 'messages: максимум 30 сообщений в истории' })
  @ValidateNested({ each: true })
  @Type(() => ChatMessageDto)
  messages!: ChatMessageDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsUUID('all', { each: true, message: 'knownBookingIds: ожидаются UUID броней' })
  knownBookingIds?: string[];
}
