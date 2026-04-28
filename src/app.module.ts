import { MiddlewareConsumer, Module, RequestMethod } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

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

@Module({
  imports: [
    // ── Config ─────────────────────────────────────────────────────────────
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),

    // ── Database ────────────────────────────────────────────────────────────
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (cfg: ConfigService) => ({
        type: 'postgres',
        host: cfg.get('DB_HOST', 'localhost'),
        port: cfg.get<number>('DB_PORT', 5432),
        username: cfg.get('DB_USERNAME', 'postgres'),
        password: cfg.get('DB_PASSWORD', 'postgres'),
        database: cfg.get('DB_NAME', 'payment_reconciliation'),
        entities: [RawTransaction, ReconciliationRecord, LedgerEntry, AuditLog],
        synchronize: cfg.get('NODE_ENV') !== 'production', // use migrations in prod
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
})
export class AppModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(RawBodyMiddleware)
      .forRoutes({ path: 'webhooks/*', method: RequestMethod.POST });
  }
}
