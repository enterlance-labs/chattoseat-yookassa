import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { Prisma } from '../generated/prisma/client';

interface KnownError {
  status: number;
  detail: string;
}

function targetLabel(meta: unknown): string | null {
  if (meta && typeof meta === 'object' && 'target' in meta) {
    const target = (meta as { target?: unknown }).target;
    if (Array.isArray(target)) return target.join(', ');
    if (typeof target === 'string') return target;
  }
  return null;
}

// Prisma-исключения — не HttpException, поэтому без этой раскладки любое из
// них (гонка слагов, будущий уникальный sha256 у медиа, внешний ключ
// event_media) улетало бы в 500. P2002 (нарушение уникальности) и P2025
// (запись не найдена/уже удалена) — минимум, который встречается уже сейчас
// и точно встретится в ветке медиа.
function fromPrismaError(exception: unknown): KnownError | null {
  if (!(exception instanceof Prisma.PrismaClientKnownRequestError)) return null;

  if (exception.code === 'P2002') {
    const field = targetLabel(exception.meta);
    return {
      status: HttpStatus.CONFLICT,
      detail: field
        ? `Значение поля "${field}" уже занято`
        : 'Значение должно быть уникальным',
    };
  }

  if (exception.code === 'P2025') {
    return { status: HttpStatus.NOT_FOUND, detail: 'Запись не найдена' };
  }

  return null;
}

// express/body-parser бросает свои ошибки (например, PayloadTooLargeError на
// теле больше лимита) через пакет http-errors — это обычный Error с
// числовым .status/.statusCode и .expose === true (пометка «безопасно
// показать клиенту»), а не HttpException. Раньше это тоже уходило в 500:
// тело больше 100 КБ давало 500 вместо 413.
function fromHttpErrorsStyle(exception: unknown): KnownError | null {
  if (typeof exception !== 'object' || exception === null) return null;
  const err = exception as {
    status?: unknown;
    statusCode?: unknown;
    expose?: unknown;
    message?: unknown;
  };
  if (err.expose !== true) return null;

  const status =
    typeof err.status === 'number'
      ? err.status
      : typeof err.statusCode === 'number'
        ? err.statusCode
        : null;
  if (status === null) return null;

  return {
    status,
    detail: typeof err.message === 'string' ? err.message : 'Ошибка запроса',
  };
}

// ValidationPipe кладёт сообщения по полям в тело ответа исключения массивом,
// а exception.message при этом равен бесполезному «Bad Request Exception»:
// Nest берёт имя класса, когда message — не строка. Проверено на живом Nest.
// Без этой раскладки форма админки не может показать, какое поле неверно.
function fieldErrors(exception: HttpException): string[] | null {
  const response = exception.getResponse();
  if (typeof response !== 'object' || response === null) return null;

  const message = (response as { message?: unknown }).message;
  if (!Array.isArray(message)) return null;

  const strings = message.filter(
    (item): item is string => typeof item === 'string',
  );
  return strings.length > 0 ? strings : null;
}

function isAbortedUpload(exception: unknown, request: Request): boolean {
  return (
    exception instanceof Error &&
    (exception.message === 'Request aborted' ||
      exception.message === 'Request closed') &&
    (request.aborted || request.destroyed)
  );
}

// RFC 9457. Тело ошибки одинаково для всех эндпоинтов, чтобы клиент разбирал
// его одним кодом, а не угадывал по форме ответа.
@Catch()
export class ProblemJsonFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemJsonFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    // Multer передаёт сюда обычный Error, когда браузер закрыл вкладку,
    // отменил загрузку или оборвал соединение. Это не ошибка API, а отправить
    // problem+json уже некуда: сокет закрыт. Не засоряем ERROR-лог и не
    // пытаемся писать в уничтоженный response.
    if (isAbortedUpload(exception, request)) return;

    const known = fromPrismaError(exception) ?? fromHttpErrorsStyle(exception);

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : (known?.status ?? HttpStatus.INTERNAL_SERVER_ERROR);

    const sensitiveSettingsRequest =
      /^\/api\/finance\/(?:settings|connection)\/?$/.test(
        request.originalUrl?.split('?', 1)[0] ?? '',
      );
    const errors =
      exception instanceof HttpException && !sensitiveSettingsRequest
        ? fieldErrors(exception)
        : null;

    const rawDetail = errors
      ? 'Проверьте заполнение полей'
      : exception instanceof HttpException
        ? exception.message
        : (known?.detail ?? 'Внутренняя ошибка сервера');
    // Nest's JSON parser errors can quote fragments of an invalid token body.
    // Settings validators emit only fixed field labels and server-owned text.
    const detail =
      sensitiveSettingsRequest &&
      status === HttpStatus.BAD_REQUEST &&
      !/^(?:mcpToken:|gatewayId:|profileId:|name:|kind:|body:|Неизвестные параметры настроек)/u.test(
        rawDetail,
      )
        ? 'Некорректный запрос настроек магазина'
        : rawDetail;

    if (status >= 500) {
      this.logger.error(exception);
    }

    response
      .status(status)
      .type('application/problem+json')
      .json({
        type: 'about:blank',
        title: HttpStatus[status] ?? 'Error',
        status,
        detail,
        instance: request.originalUrl?.split('?', 1)[0],
        ...(errors ? { errors } : {}),
      });
  }
}
