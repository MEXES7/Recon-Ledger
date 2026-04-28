import {
  Entity, PrimaryGeneratedColumn, Column, CreateDateColumn,
  Index, OneToOne, OneToMany,
} from 'typeorm';
import { PaymentSource, TransactionStatus, TransactionType } from '../../common/enums';
import { ReconciliationRecord } from '../../reconciliation/entities/reconciliation-record.entity';
import { AuditLog } from '../../audit/entities/audit-log.entity';

@Entity('raw_transactions')
@Index(['source', 'sourceTxId'], { unique: true })
@Index(['reference'])
@Index(['txDate'])
@Index(['status'])
export class RawTransaction {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'enum', enum: PaymentSource })
  source: PaymentSource;

  /** ID assigned by the external payment provider */
  @Column({ name: 'source_tx_id', length: 255 })
  sourceTxId: string;

  /** Stored as string to preserve exact decimal precision */
  @Column({ type: 'numeric', precision: 18, scale: 6 })
  amount: string;

  @Column({ length: 3, default: 'USD' })
  currency: string;

  @Column({ name: 'tx_type', type: 'enum', enum: TransactionType })
  txType: TransactionType;

  @Column({ nullable: true, type: 'text' })
  description: string;

  /** Invoice / order reference used during matching */
  @Column({ nullable: true, length: 255 })
  reference: string;

  @Column({ type: 'enum', enum: TransactionStatus, default: TransactionStatus.PENDING })
  status: TransactionStatus;

  /** Original JSON payload from the provider — never mutated */
  @Column({ name: 'raw_payload', type: 'text', nullable: true })
  rawPayload: string;

  @Column({ name: 'tx_date', type: 'timestamptz' })
  txDate: Date;

  @CreateDateColumn({ name: 'ingested_at', type: 'timestamptz' })
  ingestedAt: Date;

  // ── Relations ────────────────────────────────────────────────────────────

  @OneToOne(() => ReconciliationRecord, (r) => r.rawTransaction)
  reconciliation: ReconciliationRecord;

  @OneToMany(() => AuditLog, (a) => a.transaction)
  auditLogs: AuditLog[];
}
