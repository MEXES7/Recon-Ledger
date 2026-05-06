import { MiddlewareConsumer, Module, RequestMethod } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import * as bodyParser from 'body-parser';

import { RawTransaction } from './transactions/entities/raw-transaction.entity';
import { ReconciliationRecord } from './reconciliation/entities/reconciliation-record.entity';
import { LedgerEntry } from './ledger/entities/ledger-entry.entity';
import { AuditLog } from './audit/entities/audit-log.entity';

import { TransactionsModule } from './transactions/transactions.module';
import { ReconciliationModule } from './reconciliation/reconciliation.module';
import { LedgerModule } from './ledger/ledger.module';
import { AuditModule } from './audit/audit.module';
import { RawBodyMiddleware } from './webhook/raw-body.middleware';
import { WebhookModule } from './webhook/webhook.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (cfg: ConfigService) => ({
        type: 'postgres',
        // Use the URL property here
        url: cfg.get<string>('DB_URL'),
        entities: [RawTransaction, ReconciliationRecord, LedgerEntry, AuditLog],
        synchronize: cfg.get('NODE_ENV') !== 'production',
        logging: cfg.get('NODE_ENV') === 'development',
        ssl:
          cfg.get('NODE_ENV') === 'production'
            ? { rejectUnauthorized: false }
            : false,
      }),
    }),

    // ── Feature modules ─────────────────────────────────────────────────────
    TransactionsModule,
    ReconciliationModule,
    LedgerModule,
    AuditModule,
    WebhookModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(RawBodyMiddleware)
      .forRoutes({ path: 'webhooks/*path', method: RequestMethod.POST }); // 👈 *path instead of *

    consumer.apply(bodyParser.json()).forRoutes('*path'); // 👈 same here
  }
}
