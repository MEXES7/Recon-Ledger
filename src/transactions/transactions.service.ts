import {
  Injectable,
  ConflictException,
  Logger,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { parse as csvParse } from 'csv-parse/sync';
import { RawTransaction } from './entities/raw-transaction.entity';
import {
  IngestTransactionDto,
  BulkIngestDto,
} from './dto/ingest-transaction.dto';
import { AuditService } from '../audit/audit.service';
import {
  AuditAction,
  PaymentSource,
  TransactionStatus,
  TransactionType,
} from '../common/enums';

@Injectable()
export class TransactionsService {
  private readonly logger = new Logger(TransactionsService.name);

  constructor(
    @InjectRepository(RawTransaction)
    private readonly txRepo: Repository<RawTransaction>,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource,
  ) {}

  // ── Single ingest ─────────────────────────────────────────────────────────

  async ingest(
    dto: IngestTransactionDto,
    performedBy = 'system',
  ): Promise<RawTransaction> {
    // Idempotency: same (source, sourceTxId) → return existing row
    const existing = await this.txRepo.findOne({
      where: { source: dto.source, sourceTxId: dto.sourceTxId },
    });

    if (existing) {
      this.logger.warn(
        `Duplicate ingest attempt: ${dto.source}/${dto.sourceTxId}`,
      );
      // Mark duplicate status only if still pending
      if (existing.status === TransactionStatus.PENDING) {
        existing.status = TransactionStatus.DUPLICATE;
        await this.txRepo.save(existing);
        await this.auditService.log({
          entityType: 'RawTransaction',
          entityId: existing.id,
          action: AuditAction.UPDATED,
          beforeState: { status: TransactionStatus.PENDING },
          afterState: { status: TransactionStatus.DUPLICATE },
          reason: 'Duplicate ingestion detected',
          performedBy,
          transactionId: existing.id,
        });
      }
      return existing;
    }

    const tx = this.txRepo.create({
      source: dto.source,
      sourceTxId: dto.sourceTxId,
      amount: dto.amount,
      currency: dto.currency ?? 'USD',
      txType: dto.txType,
      description: dto.description,
      reference: dto.reference,
      txDate: new Date(dto.txDate),
      rawPayload: dto.rawPayload ? JSON.stringify(dto.rawPayload) : null,
      status: TransactionStatus.PENDING,
    } as Partial<RawTransaction>);

    const saved = await this.txRepo.save(tx);

    await this.auditService.log({
      entityType: 'RawTransaction',
      entityId: saved.id,
      action: AuditAction.CREATED,
      afterState: {
        source: saved.source,
        amount: saved.amount,
        status: saved.status,
      },
      performedBy,
      transactionId: saved.id,
    });

    return saved;
  }

  // ── Bulk ingest ───────────────────────────────────────────────────────────

  async bulkIngest(
    dto: BulkIngestDto,
    performedBy = 'system',
  ): Promise<{ ingested: number; duplicates: number; errors: string[] }> {
    let ingested = 0;
    let duplicates = 0;
    const errors: string[] = [];

    for (const item of dto.transactions) {
      try {
        const result = await this.ingest(item, performedBy);
        if (result.status === TransactionStatus.DUPLICATE) {
          duplicates++;
        } else {
          ingested++;
        }
      } catch (err) {
        errors.push(`${item.sourceTxId}: ${err.message}`);
      }
    }

    return { ingested, duplicates, errors };
  }

  // ── CSV ingest (Bank statements) ──────────────────────────────────────────

  async ingestCsv(
    csvBuffer: Buffer,
    source: PaymentSource = PaymentSource.BANK,
    performedBy = 'system',
  ): Promise<{ ingested: number; duplicates: number; errors: string[] }> {
    let records: any[];

    try {
      records = csvParse(csvBuffer, {
        columns: true,
        skip_empty_lines: true,
        trim: true,
      });
    } catch (err) {
      throw new BadRequestException(`CSV parse error: ${err.message}`);
    }

    const dtos: IngestTransactionDto[] = records.map((row, i) => {
      const amount = parseFloat(row.amount ?? row.Amount ?? row.AMOUNT);
      if (isNaN(amount))
        throw new BadRequestException(`Row ${i + 1}: invalid amount`);

      return {
        source,
        sourceTxId:
          row.id ?? row.transaction_id ?? row.ref ?? `csv-${source}-${i}`,
        amount: Math.abs(amount).toFixed(6),
        currency: row.currency ?? row.Currency ?? 'USD',
        txType: amount < 0 ? TransactionType.DEBIT : TransactionType.CREDIT,
        description: row.description ?? row.Description ?? row.memo ?? '',
        reference: row.reference ?? row.Reference ?? row.order_id ?? '',
        txDate:
          row.date ??
          row.Date ??
          row.transaction_date ??
          new Date().toISOString(),
        rawPayload: row,
      };
    });

    return this.bulkIngest({ transactions: dtos }, performedBy);
  }

  // ── Queries ───────────────────────────────────────────────────────────────

  async findAll(filters: {
    source?: PaymentSource;
    status?: TransactionStatus;
    from?: string;
    to?: string;
    limit?: number;
    offset?: number;
  }) {
    const qb = this.txRepo.createQueryBuilder('tx');

    if (filters.source)
      qb.andWhere('tx.source = :source', { source: filters.source });
    if (filters.status)
      qb.andWhere('tx.status = :status', { status: filters.status });
    if (filters.from)
      qb.andWhere('tx.txDate >= :from', { from: new Date(filters.from) });
    if (filters.to)
      qb.andWhere('tx.txDate <= :to', { to: new Date(filters.to) });

    qb.orderBy('tx.txDate', 'DESC')
      .take(filters.limit ?? 50)
      .skip(filters.offset ?? 0);

    const [items, total] = await qb.getManyAndCount();
    return { items, total };
  }

  async findOne(id: string): Promise<RawTransaction> {
    return this.txRepo.findOneOrFail({ where: { id } });
  }

  async findPendingForReconciliation(): Promise<RawTransaction[]> {
    return this.txRepo.find({
      where: { status: TransactionStatus.PENDING },
      order: { txDate: 'ASC' },
    });
  }
}
