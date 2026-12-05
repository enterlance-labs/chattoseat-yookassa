// Первым импортом: наполняет process.env из локального файла.
import './config/load-env-file';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './configure-app';
import { Env } from './config/env';
import { ENV } from './config/env.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  await app.listen(app.get<Env>(ENV).PORT);
}

void bootstrap();
