import { DataSource } from 'typeorm';
import * as dotenv from 'dotenv';
dotenv.config();

import { RawTransaction } from './transactions/entities/raw-transaction.entity';
import { ReconciliationRecord } from './reconciliation/entities/reconciliation-record.entity';
import { LedgerEntry } from './ledger/entities/ledger-entry.entity';
import { AuditLog } from './audit/entities/audit-log.entity';

export default new DataSource({
  type: 'postgres',
  host:     process.env.DB_HOST     ?? 'localhost',
  port:     Number(process.env.DB_PORT ?? 5432),
  username: process.env.DB_USERNAME ?? 'postgres',
  password: process.env.DB_PASSWORD ?? 'postgres',
  database: process.env.DB_NAME     ?? 'payment_reconciliation',
  entities: [RawTransaction, ReconciliationRecord, LedgerEntry, AuditLog],
  migrations: ['src/migrations/*.ts'],
  logging: true,
});
