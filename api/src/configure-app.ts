import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ProblemJsonFilter } from './common/problem-json.filter';
import { Env } from './config/env';
import { ENV } from './config/env.module';

// Публичный префикс /api одинаков локально и при развёртывании.
export function configureApp(app: INestApplication): INestApplication {
  const env = app.get<Env>(ENV);
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useGlobalFilters(new ProblemJsonFilter());
  app.enableCors({ origin: env.WEB_ORIGINS });
  return app;
}
