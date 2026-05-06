import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import helmet from 'helmet';
import * as compression from 'compression';

import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    bodyParser: false, // 👈 Add this — disables global body parser
  });
  const logger = new Logger('Bootstrap');

  // ── Security & compression ───────────────────────────────────────────────
  app.use(helmet());
  // app.use(compression());
  app.enableCors();

  // ── Global validation ────────────────────────────────────────────────────
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  // ── Swagger / OpenAPI ────────────────────────────────────────────────────
  const config = new DocumentBuilder()
    .setTitle('Payment Reconciliation API')
    .setDescription(
      'Ingest transactions from multiple payment sources, reconcile inconsistencies, ' +
        'and produce a financially correct double-entry ledger with full audit trails.',
    )
    .setVersion('1.0')
    .addTag('Webhooks', 'Get data from webhooks')
    .addTag('Transactions', 'Ingest & query raw payment transactions')
    .addTag('Reconciliation', 'Match & reconcile transactions across sources')
    .addTag('Ledger', 'Double-entry ledger & trial balance')
    .addTag('Audit', 'Immutable audit trail for all state changes')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  logger.log(`🚀 Server running on http://localhost:${port}`);
  logger.log(`📖 Swagger docs at http://localhost:${port}/api/docs`);
}

bootstrap();
