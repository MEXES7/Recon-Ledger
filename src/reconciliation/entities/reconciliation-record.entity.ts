import {
  Entity, PrimaryGeneratedColumn, Column, CreateDateColumn,
  UpdateDateColumn, OneToOne, JoinColumn, ManyToOne, Index,
} from 'typeorm';
import { ReconciliationResult, TransactionStatus } from '../../common/enums';
import { RawTransaction } from '../../transactions/entities/raw-transaction.entity';

@Entity('reconciliation_records')
@Index(['result'])
@Index(['reconciledAt'])
export class ReconciliationRecord {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // ── Primary transaction being reconciled ─────────────────────────────────
  @OneToOne(() => RawTransaction, (t) => t.reconciliation, { eager: true })
  @JoinColumn({ name: 'raw_transaction_id' })
  rawTransaction: RawTransaction;

  @Column({ name: 'raw_transaction_id' })
  rawTransactionId: string;

  // ── Matched counterpart (e.g. bank statement entry vs Stripe charge) ──────
  @ManyToOne(() => RawTransaction, { nullable: true, eager: true })
  @JoinColumn({ name: 'matched_transaction_id' })
  matchedTransaction: RawTransaction;

  @Column({ name: 'matched_transaction_id', nullable: true })
  matchedTransactionId: string;

  // ── Reconciliation outcome ────────────────────────────────────────────────
  @Column({ type: 'enum', enum: ReconciliationResult })
  result: ReconciliationResult;

  /** Amount difference between the two sides (0.000000 = perfect match) */
  @Column({ type: 'numeric', precision: 18, scale: 6, default: '0' })
  discrepancy: string;

  /** Human-readable explanation of why this record was flagged / matched */
  @Column({ type: 'text', nullable: true })
  notes: string;

  @Column({ type: 'enum', enum: TransactionStatus })
  status: TransactionStatus;

  @Column({ name: 'reconciled_at', type: 'timestamptz', nullable: true })
  reconciledAt: Date;

  /** Operator who manually overrode / approved the reconciliation */
  @Column({ name: 'reconciled_by', nullable: true, length: 255 })
  reconciledBy: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
