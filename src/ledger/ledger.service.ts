import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, EntityManager } from 'typeorm';
import Decimal from 'decimal.js';

import { LedgerEntry } from './entities/ledger-entry.entity';
import { ReconciliationRecord } from '../reconciliation/entities/reconciliation-record.entity';
import { LedgerEntryType, TransactionType } from '../common/enums';

/**
 * Chart of Accounts (simplified).
 * In production, load from a database table and allow customisation.
 */
const COA = {
  CASH:           { code: '1000', name: 'Cash & Bank' },
  ACCOUNTS_REC:   { code: '1100', name: 'Accounts Receivable' },
  REVENUE:        { code: '4000', name: 'Revenue' },
  PAYMENT_FEES:   { code: '6100', name: 'Payment Processing Fees' },
  SUSPENSE:       { code: '9000', name: 'Suspense / Clearing' },
};

@Injectable()
export class LedgerService {
  private readonly logger = new Logger(LedgerService.name);

  constructor(
    @InjectRepository(LedgerEntry)
    private readonly ledgerRepo: Repository<LedgerEntry>,
  ) {}

  /**
   * Post a pair of double-entry bookkeeping rows for a reconciled transaction.
   * Every CREDIT transaction (money received):
   *   DR  Cash (1000)
   *   CR  Revenue (4000)
   * Every DEBIT transaction (money paid out / fee):
   *   DR  Expense/Fee account
   *   CR  Cash (1000)
   */
  async postFromReconciliation(
    rec: ReconciliationRecord,
    em?: EntityManager,
  ): Promise<LedgerEntry[]> {
    const repo = em ? em.getRepository(LedgerEntry) : this.ledgerRepo;
    const tx = rec.rawTransaction;
    if (!tx) return [];

    const amount = tx.amount;
    const date   = tx.txDate ?? new Date();
    const recId  = rec.id;
    const txId   = tx.id;

    let debitAccount  = COA.SUSPENSE;
    let creditAccount = COA.SUSPENSE;

    if (tx.txType === TransactionType.CREDIT) {
      debitAccount  = COA.CASH;
      creditAccount = COA.REVENUE;
    } else {
      debitAccount  = COA.PAYMENT_FEES;
      creditAccount = COA.CASH;
    }

    const [debitBalance, creditBalance] = await Promise.all([
      this.getRunningBalance(debitAccount.code, repo),
      this.getRunningBalance(creditAccount.code, repo),
    ]);

    const newDebitBal  = new Decimal(debitBalance).plus(amount).toFixed(6);
    const newCreditBal = new Decimal(creditBalance).minus(amount).toFixed(6);

    const entries = repo.create([
      {
        accountCode:    debitAccount.code,
        accountName:    debitAccount.name,
        type:           LedgerEntryType.DEBIT,
        amount,
        currency:       tx.currency,
        description:    `[${tx.source}] ${tx.description ?? tx.sourceTxId}`,
        reconciliationId: recId,
        rawTransactionId: txId,
        runningBalance: newDebitBal,
        entryDate:      date,
      },
      {
        accountCode:    creditAccount.code,
        accountName:    creditAccount.name,
        type:           LedgerEntryType.CREDIT,
        amount,
        currency:       tx.currency,
        description:    `[${tx.source}] ${tx.description ?? tx.sourceTxId}`,
        reconciliationId: recId,
        rawTransactionId: txId,
        runningBalance: newCreditBal,
        entryDate:      date,
      },
    ]);

    const saved = await repo.save(entries);
    this.logger.debug(`Posted ${saved.length} ledger entries for reconciliation ${recId}`);
    return saved;
  }

  private async getRunningBalance(
    accountCode: string,
    repo: Repository<LedgerEntry>,
  ): Promise<string> {
    const last = await repo.findOne({
      where: { accountCode },
      order: { entryDate: 'DESC', createdAt: 'DESC' },
    });
    return last?.runningBalance ?? '0';
  }

  // ── Ledger queries ────────────────────────────────────────────────────────

  async getAccountLedger(
    accountCode: string,
    from?: string,
    to?: string,
    limit = 100,
    offset = 0,
  ) {
    const qb = this.ledgerRepo.createQueryBuilder('le')
      .where('le.accountCode = :code', { code: accountCode });

    if (from) qb.andWhere('le.entryDate >= :from', { from: new Date(from) });
    if (to)   qb.andWhere('le.entryDate <= :to',   { to: new Date(to) });

    qb.orderBy('le.entryDate', 'DESC').take(limit).skip(offset);

    const [items, total] = await qb.getManyAndCount();
    return { items, total };
  }

  async getTrialBalance(): Promise<Array<{ accountCode: string; accountName: string; balance: string; currency: string }>> {
    const rows = await this.ledgerRepo
      .createQueryBuilder('le')
      .select('le.accountCode', 'accountCode')
      .addSelect('le.accountName', 'accountName')
      .addSelect('le.currency', 'currency')
      .addSelect(
        `SUM(CASE WHEN le.type = 'debit' THEN CAST(le.amount AS DECIMAL) ELSE -CAST(le.amount AS DECIMAL) END)`,
        'balance',
      )
      .groupBy('le.accountCode')
      .addGroupBy('le.accountName')
      .addGroupBy('le.currency')
      .orderBy('le.accountCode', 'ASC')
      .getRawMany();

    return rows.map((r) => ({
      accountCode: r.accountCode,
      accountName: r.accountName,
      currency: r.currency,
      balance: new Decimal(r.balance ?? 0).toFixed(2),
    }));
  }

  async getLedgerSummary() {
    const trialBalance = await this.getTrialBalance();
    const totalDebits = await this.ledgerRepo
      .createQueryBuilder('le')
      .select(`SUM(CAST(le.amount AS DECIMAL))`, 'total')
      .where(`le.type = 'debit'`)
      .getRawOne();

    const totalCredits = await this.ledgerRepo
      .createQueryBuilder('le')
      .select(`SUM(CAST(le.amount AS DECIMAL))`, 'total')
      .where(`le.type = 'credit'`)
      .getRawOne();

    const debit  = new Decimal(totalDebits?.total  ?? 0).toFixed(2);
    const credit = new Decimal(totalCredits?.total ?? 0).toFixed(2);
    const balanced = new Decimal(debit).equals(new Decimal(credit));

    return { trialBalance, totalDebits: debit, totalCredits: credit, balanced };
  }
}
