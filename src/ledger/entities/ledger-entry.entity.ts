import {
  Entity, PrimaryGeneratedColumn, Column, CreateDateColumn,
  Index, ManyToOne, JoinColumn,
} from 'typeorm';
import { LedgerEntryType } from '../../common/enums';
import { RawTransaction } from '../../transactions/entities/raw-transaction.entity';

/**
 * Implements double-entry bookkeeping.
 * Every financial event produces exactly TWO entries:
 *   one DEBIT and one CREDIT for the same amount.
 * The ledger is append-only — rows are never updated or deleted.
 */
@Entity('ledger_entries')
@Index(['accountCode'])
@Index(['reconciliationId'])
@Index(['entryDate'])
export class LedgerEntry {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Chart-of-accounts code (e.g. "1000" = Cash, "4000" = Revenue) */
  @Column({ name: 'account_code', length: 20 })
  accountCode: string;

  @Column({ name: 'account_name', length: 255 })
  accountName: string;

  @Column({ type: 'enum', enum: LedgerEntryType })
  type: LedgerEntryType;

  @Column({ type: 'numeric', precision: 18, scale: 6 })
  amount: string;

  @Column({ length: 3, default: 'USD' })
  currency: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  /** Links back to the reconciliation that generated this pair of entries */
  @Column({ name: 'reconciliation_id', nullable: true })
  reconciliationId: string;

  @ManyToOne(() => RawTransaction, { nullable: true, eager: false })
  @JoinColumn({ name: 'raw_transaction_id' })
  rawTransaction: RawTransaction;

  @Column({ name: 'raw_transaction_id', nullable: true })
  rawTransactionId: string;

  /** Running balance for the account at the time of this entry */
  @Column({ name: 'running_balance', type: 'numeric', precision: 18, scale: 6, default: '0' })
  runningBalance: string;

  @Column({ name: 'entry_date', type: 'timestamptz' })
  entryDate: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
