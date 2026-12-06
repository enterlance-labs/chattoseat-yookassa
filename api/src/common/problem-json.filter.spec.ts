import { BadRequestException, type ArgumentsHost } from '@nestjs/common';
import { ProblemJsonFilter } from './problem-json.filter';

jest.mock('../generated/prisma/client', () => ({
  Prisma: {
    PrismaClientKnownRequestError: jest.requireActual(
      '@prisma/client/runtime/client',
    ).PrismaClientKnownRequestError,
  },
}));

function renderError(
  path: string,
  exception: unknown,
): Record<string, unknown> {
  let payload: Record<string, unknown> = {};
  const response = {
    status: () => response,
    type: () => response,
    json: (body: Record<string, unknown>) => {
      payload = body;
    },
  };
  const host = {
    switchToHttp: () => ({
      getRequest: () => ({ originalUrl: path }),
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost;
  new ProblemJsonFilter().catch(exception, host);
  return payload;
}

describe('sensitive merchant settings request errors', () => {
  it.each(['/api/finance/settings', '/api/finance/connection'])(
    'does not echo JSON parser fragments containing tokens on %s',
    (path) => {
      // Nest maps body-parser SyntaxError to BadRequestException(message).
      const token = 'private-json-parser-token';
      const payload = renderError(
        path,
        new BadRequestException(
          `Unexpected token after "mcpToken":"${token}"; invalid JSON`,
        ),
      );
      expect(payload.status).toBe(400);
      expect(JSON.stringify(payload)).not.toContain(token);
      expect(payload.detail).toBe('Некорректный запрос настроек магазина');
    },
  );

  it('preserves useful server-controlled settings field validation', () => {
    expect(
      renderError(
        '/api/finance/settings',
        new BadRequestException(
          'name: ожидается непустая строка до 100 символов',
        ),
      ).detail,
    ).toBe('name: ожидается непустая строка до 100 символов');
  });
});
