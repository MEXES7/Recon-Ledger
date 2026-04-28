import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, DeepPartial, In } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import Decimal from 'decimal.js';
import { subDays, addDays } from 'date-fns';

import { ReconciliationRecord } from './entities/reconciliation-record.entity';
import { RawTransaction } from '../transactions/entities/raw-transaction.entity';
import { LedgerService } from '../ledger/ledger.service';
import { AuditService } from '../audit/audit.service';
import {
  AuditAction,
  ReconciliationResult,
  TransactionStatus,
} from '../common/enums';

export interface RunResult {
  processed: number;
  matched: number;
  partialMatches: number;
  unmatched: number;
  duplicates: number;
}

@Injectable()
export class ReconciliationService {
  private readonly logger = new Logger(ReconciliationService.name);
  private readonly tolerance: Decimal;
  private readonly matchWindowDays: number;

  constructor(
    @InjectRepository(ReconciliationRecord)
    private readonly recRepo: Repository<ReconciliationRecord>,
    @InjectRepository(RawTransaction)
    private readonly txRepo: Repository<RawTransaction>,
    private readonly ledgerService: LedgerService,
    private readonly auditService: AuditService,
    private readonly config: ConfigService,
    private readonly dataSource: DataSource,
  ) {
    this.tolerance = new Decimal(
      this.config.get<string>('RECONCILIATION_TOLERANCE', '0.01'),
    );
    this.matchWindowDays = this.config.get<number>(
      'RECONCILIATION_MATCH_WINDOW_DAYS',
      3,
    );
  }

  // ── Main reconciliation run ───────────────────────────────────────────────

  async run(performedBy = 'system'): Promise<RunResult> {
    // Fetch all pending transactions ONCE, grouped by source for fast in-memory lookup
    const pending = await this.txRepo.find({
      where: { status: TransactionStatus.PENDING },
      order: { txDate: 'ASC' },
    });

    this.logger.log(
      `Starting reconciliation run: ${pending.length} pending transactions`,
    );

    const result: RunResult = {
      processed: 0,
      matched: 0,
      partialMatches: 0,
      unmatched: 0,
      duplicates: 0,
    };

    // Build in-memory indexes so we never re-query the DB during matching
    //   sourceTxIndex: "source:sourceTxId" -> transaction  (duplicate detection)
    //   referenceIndex: "currency:reference" -> transaction[]  (reference matching)
    const sourceTxIndex = new Map<string, RawTransaction>();
    const referenceIndex = new Map<string, RawTransaction[]>();

    for (const tx of pending) {
      const sourceKey = `${tx.source}:${tx.sourceTxId}`;
      if (sourceTxIndex.has(sourceKey)) {
        // Two rows with identical (source, sourceTxId) found right in the fetch
        tx.status = TransactionStatus.DUPLICATE;
        result.duplicates++;
        result.processed++;
        continue;
      }
      sourceTxIndex.set(sourceKey, tx);

      if (tx.reference) {
        const refKey = `${tx.currency}:${tx.reference}`;
        const bucket = referenceIndex.get(refKey) ?? [];
        bucket.push(tx);
        referenceIndex.set(refKey, bucket);
      }
    }

    // Track IDs we've already paired so we don't process the matched side again
    const processed = new Set<string>();

    for (const tx of pending) {
      if (processed.has(tx.id)) continue;
      if (tx.status === TransactionStatus.DUPLICATE) {
        processed.add(tx.id);
        continue;
      }

      processed.add(tx.id);
      result.processed++;

      const outcome = await this.reconcileOne(
        tx,
        pending,
        processed,
        performedBy,
      );

      switch (outcome) {
        case ReconciliationResult.MATCHED:
          result.matched++;
          break;
        case ReconciliationResult.PARTIAL_MATCH:
          result.partialMatches++;
          break;
        case ReconciliationResult.NO_MATCH:
          result.unmatched++;
          break;
        case ReconciliationResult.DUPLICATE:
          result.duplicates++;
          break;
      }
    }

    // Persist any transactions that were only flagged as DUPLICATE in-memory above
    const inMemoryDuplicates = pending.filter(
      (tx) =>
        tx.status === TransactionStatus.DUPLICATE && !processed.has(tx.id),
    );
    if (inMemoryDuplicates.length) {
      await this.txRepo.save(inMemoryDuplicates);
    }

    this.logger.log(`Reconciliation complete: ${JSON.stringify(result)}`);
    return result;
  }

  // ── Reconcile a single transaction (no DB re-fetch) ───────────────────────

  async reconcileOne(
    tx: RawTransaction,
    // The full pending pool — passed in from run() so we match in-memory.
    // When called standalone (e.g. tests / API), we fall back to a DB query.
    pool: RawTransaction[] | null = null,
    processed: Set<string> = new Set(),
    performedBy = 'system',
  ): Promise<ReconciliationResult> {
    if (tx.status !== TransactionStatus.PENDING) {
      return ReconciliationResult.NO_MATCH;
    }

    // ── 1. Duplicate detection ──────────────────────────────────────────────
    const duplicate = pool
      ? this.findDuplicateInMemory(tx, pool, processed)
      : await this.findDuplicateInDB(tx);

    if (duplicate) return this.handleDuplicate(tx, performedBy);

    // ── 2. Find a cross-source match ────────────────────────────────────────
    const match = pool
      ? this.findMatchInMemory(tx, pool, processed)
      : await this.findMatchInDB(tx);

    if (match) {
      // Mark matched side as processed immediately so the outer loop skips it
      processed.add(match.id);

      const discrepancy = new Decimal(tx.amount)
        .minus(new Decimal(match.amount))
        .abs();

      return discrepancy.lte(this.tolerance)
        ? this.handleMatch(tx, match, discrepancy.toFixed(6), performedBy)
        : this.handlePartialMatch(
            tx,
            match,
            discrepancy.toFixed(6),
            performedBy,
          );
    }

    // ── 3. No match ─────────────────────────────────────────────────────────
    return this.handleNoMatch(tx, performedBy);
  }

  // ── In-memory matching (used by run()) ────────────────────────────────────

  private findDuplicateInMemory(
    tx: RawTransaction,
    pool: RawTransaction[],
    processed: Set<string>,
  ): RawTransaction | null {
    return (
      pool.find(
        (t) =>
          t.id !== tx.id &&
          t.source === tx.source &&
          t.sourceTxId === tx.sourceTxId &&
          !processed.has(t.id),
      ) ?? null
    );
  }

  private findMatchInMemory(
    tx: RawTransaction,
    pool: RawTransaction[],
    processed: Set<string>,
  ): RawTransaction | null {
    const windowStart = subDays(tx.txDate, this.matchWindowDays).getTime();
    const windowEnd = addDays(tx.txDate, this.matchWindowDays).getTime();
    const toleranceDecimal = this.tolerance;

    const candidates = pool.filter(
      (t) =>
        t.id !== tx.id &&
        t.source !== tx.source && // cross-source only
        t.currency === tx.currency &&
        t.status === TransactionStatus.PENDING &&
        !processed.has(t.id) &&
        t.txDate.getTime() >= windowStart &&
        t.txDate.getTime() <= windowEnd,
    );

    // Strategy A: reference match
    if (tx.reference) {
      const refMatch = candidates.find((t) => t.reference === tx.reference);
      if (refMatch) return refMatch;
    }

    // Strategy B: closest amount within tolerance
    let best: RawTransaction | null = null;
    let bestTimeDiff = Infinity;

    for (const candidate of candidates) {
      const diff = new Decimal(tx.amount).minus(candidate.amount).abs();
      if (diff.lte(toleranceDecimal)) {
        const timeDiff = Math.abs(
          tx.txDate.getTime() - candidate.txDate.getTime(),
        );
        if (timeDiff < bestTimeDiff) {
          bestTimeDiff = timeDiff;
          best = candidate;
        }
      }
    }

    return best;
  }

  // ── DB fallback matching (used when reconcileOne is called standalone) ────

  private async findDuplicateInDB(
    tx: RawTransaction,
  ): Promise<RawTransaction | null> {
    return this.txRepo
      .createQueryBuilder('t')
      .where('t.source = :source', { source: tx.source })
      .andWhere('t.sourceTxId = :sid', { sid: tx.sourceTxId })
      .andWhere('t.id != :id', { id: tx.id })
      .getOne();
  }

  private async findMatchInDB(
    tx: RawTransaction,
  ): Promise<RawTransaction | null> {
    const windowStart = subDays(tx.txDate, this.matchWindowDays);
    const windowEnd = addDays(tx.txDate, this.matchWindowDays);

    if (tx.reference) {
      const refMatch = await this.txRepo
        .createQueryBuilder('t')
        .where('t.source != :source', { source: tx.source })
        .andWhere('t.reference = :ref', { ref: tx.reference })
        .andWhere('t.status = :status', { status: TransactionStatus.PENDING })
        .andWhere('t.txDate BETWEEN :start AND :end', {
          start: windowStart,
          end: windowEnd,
        })
        .getOne();
      if (refMatch) return refMatch;
    }

    const tolerance = this.tolerance.toFixed(6);
    return this.txRepo
      .createQueryBuilder('t')
      .where('t.source != :source', { source: tx.source })
      .andWhere('t.currency = :currency', { currency: tx.currency })
      .andWhere(
        'ABS(CAST(t.amount AS DECIMAL) - CAST(:amount AS DECIMAL)) <= CAST(:tol AS DECIMAL)',
        { amount: tx.amount, tol: tolerance },
      )
      .andWhere('t.status = :status', { status: TransactionStatus.PENDING })
      .andWhere('t.txDate BETWEEN :start AND :end', {
        start: windowStart,
        end: windowEnd,
      })
      .orderBy(
        'ABS(EXTRACT(EPOCH FROM (t.txDate - :txDate::timestamptz)))',
        'ASC',
      )
      .setParameter('txDate', tx.txDate.toISOString())
      .getOne();
  }

  // ── Outcome handlers ──────────────────────────────────────────────────────

  private async handleMatch(
    tx: RawTransaction,
    match: RawTransaction,
    discrepancy: string,
    performedBy: string,
  ): Promise<ReconciliationResult> {
    await this.dataSource.transaction(async (em) => {
      tx.status = TransactionStatus.RECONCILED;
      match.status = TransactionStatus.RECONCILED;
      await em.save(RawTransaction, [tx, match]);

      const recData: DeepPartial<ReconciliationRecord> = {
        rawTransaction: tx,
        matchedTransaction: match,
        result: ReconciliationResult.MATCHED,
        discrepancy,
        status: TransactionStatus.RECONCILED,
        reconciledAt: new Date(),
        reconciledBy: performedBy,
        notes: `Matched: ${tx.source} <-> ${match.source}`,
      };
      const rec = em.create(ReconciliationRecord, recData);
      const saved = await em.save(ReconciliationRecord, rec);

      await this.ledgerService.postFromReconciliation(saved, em);

      await this.auditService.logWithEm(em, {
        entityType: 'RawTransaction',
        entityId: tx.id,
        action: AuditAction.RECONCILED,
        afterState: {
          status: TransactionStatus.RECONCILED,
          matchedWith: match.id,
        },
        performedBy,
        transactionId: tx.id,
      });
      await this.auditService.logWithEm(em, {
        entityType: 'RawTransaction',
        entityId: match.id,
        action: AuditAction.RECONCILED,
        afterState: {
          status: TransactionStatus.RECONCILED,
          matchedWith: tx.id,
        },
        performedBy,
        transactionId: match.id,
      });
    });

    return ReconciliationResult.MATCHED;
  }

  private async handlePartialMatch(
    tx: RawTransaction,
    match: RawTransaction,
    discrepancy: string,
    performedBy: string,
  ): Promise<ReconciliationResult> {
    await this.dataSource.transaction(async (em) => {
      tx.status = TransactionStatus.DISPUTED;
      match.status = TransactionStatus.DISPUTED;
      await em.save(RawTransaction, [tx, match]);

      const partialData: DeepPartial<ReconciliationRecord> = {
        rawTransaction: tx,
        matchedTransaction: match,
        result: ReconciliationResult.PARTIAL_MATCH,
        discrepancy,
        status: TransactionStatus.DISPUTED,
        notes: `Partial match - discrepancy of ${discrepancy} ${tx.currency} exceeds tolerance`,
      };
      const rec = em.create(ReconciliationRecord, partialData);
      await em.save(ReconciliationRecord, rec);

      await this.auditService.logWithEm(em, {
        entityType: 'RawTransaction',
        entityId: tx.id,
        action: AuditAction.DISPUTED,
        afterState: { discrepancy, matchedWith: match.id },
        reason: `Amount discrepancy: ${discrepancy}`,
        performedBy,
        transactionId: tx.id,
      });
    });

    return ReconciliationResult.PARTIAL_MATCH;
  }

  private async handleNoMatch(
    tx: RawTransaction,
    performedBy: string,
  ): Promise<ReconciliationResult> {
    await this.dataSource.transaction(async (em) => {
      tx.status = TransactionStatus.UNMATCHED;
      await em.save(RawTransaction, tx);

      const noMatchData: DeepPartial<ReconciliationRecord> = {
        rawTransaction: tx,
        result: ReconciliationResult.NO_MATCH,
        discrepancy: '0',
        status: TransactionStatus.UNMATCHED,
        notes: 'No matching transaction found within window',
      };
      const rec = em.create(ReconciliationRecord, noMatchData);
      await em.save(ReconciliationRecord, rec);

      await this.auditService.logWithEm(em, {
        entityType: 'RawTransaction',
        entityId: tx.id,
        action: AuditAction.UPDATED,
        afterState: { status: TransactionStatus.UNMATCHED },
        performedBy,
        transactionId: tx.id,
      });
    });

    return ReconciliationResult.NO_MATCH;
  }

  private async handleDuplicate(
    tx: RawTransaction,
    performedBy: string,
  ): Promise<ReconciliationResult> {
    tx.status = TransactionStatus.DUPLICATE;
    await this.txRepo.save(tx);

    await this.auditService.log({
      entityType: 'RawTransaction',
      entityId: tx.id,
      action: AuditAction.UPDATED,
      afterState: { status: TransactionStatus.DUPLICATE },
      reason: 'Identified as duplicate during reconciliation',
      performedBy,
      transactionId: tx.id,
    });

    return ReconciliationResult.DUPLICATE;
  }

  // ── Manual override (dispute resolution) ─────────────────────────────────

  async manualReconcile(
    recordId: string,
    notes: string,
    performedBy: string,
  ): Promise<ReconciliationRecord> {
    const rec = await this.recRepo.findOne({
      where: { id: recordId },
      relations: ['rawTransaction', 'matchedTransaction'],
    });
    if (!rec)
      throw new NotFoundException(
        `Reconciliation record ${recordId} not found`,
      );

    await this.dataSource.transaction(async (em) => {
      rec.result = ReconciliationResult.MATCHED;
      rec.status = TransactionStatus.RECONCILED;
      rec.notes = notes;
      rec.reconciledAt = new Date();
      rec.reconciledBy = performedBy;
      await em.save(ReconciliationRecord, rec);

      if (rec.rawTransaction) {
        rec.rawTransaction.status = TransactionStatus.RECONCILED;
        await em.save(RawTransaction, rec.rawTransaction);
      }

      await this.auditService.logWithEm(em, {
        entityType: 'ReconciliationRecord',
        entityId: rec.id,
        action: AuditAction.RECONCILED,
        afterState: { result: ReconciliationResult.MATCHED, notes },
        reason: 'Manual override by operator',
        performedBy,
      });

      await this.ledgerService.postFromReconciliation(rec, em);
    });

    return rec;
  }

  // ── Queries ───────────────────────────────────────────────────────────────

  async findAll(filters: {
    result?: ReconciliationResult;
    limit?: number;
    offset?: number;
  }) {
    const qb = this.recRepo
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.rawTransaction', 'tx')
      .leftJoinAndSelect('r.matchedTransaction', 'mtx');

    if (filters.result)
      qb.andWhere('r.result = :result', { result: filters.result });

    qb.orderBy('r.createdAt', 'DESC')
      .take(filters.limit ?? 50)
      .skip(filters.offset ?? 0);

    const [items, total] = await qb.getManyAndCount();
    return { items, total };
  }
}
