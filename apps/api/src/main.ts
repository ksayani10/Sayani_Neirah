// Load apps/api/.env when present (Node 22 built-in); real environment variables take precedence.
try {
  process.loadEnvFile('.env');
} catch {
  /* no .env file */
}

import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { AppModule } from './app.module';

export function configureApp(app: INestApplication) {
  app.use(helmet());
  app.enableCors({ origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000' });
  return app;
}

async function bootstrap() {
  const app = configureApp(await NestFactory.create(AppModule));
  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port);
  console.log(`API listening on http://localhost:${port}`);
}

if (require.main === module) void bootstrap();
