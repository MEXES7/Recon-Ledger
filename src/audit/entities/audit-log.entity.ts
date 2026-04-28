import {
  Entity, PrimaryGeneratedColumn, Column, CreateDateColumn,
  ManyToOne, JoinColumn, Index,
} from 'typeorm';
import { AuditAction } from '../../common/enums';
import { RawTransaction } from '../../transactions/entities/raw-transaction.entity';

/**
 * Immutable audit trail.
 * Every state change across the system writes a row here.
 * Rows are NEVER updated or deleted.
 */
@Entity('audit_logs')
@Index(['entityType', 'entityId'])
@Index(['action'])
@Index(['createdAt'])
export class AuditLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Which table / aggregate was affected */
  @Column({ name: 'entity_type', length: 100 })
  entityType: string;

  /** PK of the affected row */
  @Column({ name: 'entity_id', length: 36 })
  entityId: string;

  @Column({ type: 'enum', enum: AuditAction })
  action: AuditAction;

  /** State before the change (JSON) */
  @Column({ name: 'before_state', type: 'jsonb', nullable: true })
  beforeState: Record<string, any>;

  /** State after the change (JSON) */
  @Column({ name: 'after_state', type: 'jsonb', nullable: true })
  afterState: Record<string, any>;

  /** Free-text reason / comment */
  @Column({ type: 'text', nullable: true })
  reason: string;

  /** User / system actor that triggered the change */
  @Column({ name: 'performed_by', length: 255, default: 'system' })
  performedBy: string;

  /** IP address of the requester (for API-triggered actions) */
  @Column({ name: 'ip_address', length: 45, nullable: true })
  ipAddress: string;

  // Optional link to the transaction for quick joins
  @ManyToOne(() => RawTransaction, (t) => t.auditLogs, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'transaction_id' })
  transaction: RawTransaction;

  @Column({ name: 'transaction_id', nullable: true })
  transactionId: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
