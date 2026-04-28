export enum PaymentSource {
  STRIPE = 'stripe',
  PAYSTACK = 'paystack',
  FLUTTERWAVE = 'flutterwave',
  BANK = 'bank',
  MANUAL = 'manual',
}

export enum TransactionStatus {
  PENDING = 'pending',
  MATCHED = 'matched',
  UNMATCHED = 'unmatched',
  DUPLICATE = 'duplicate',
  RECONCILED = 'reconciled',
  DISPUTED = 'disputed',
}

export enum TransactionType {
  DEBIT = 'debit',
  CREDIT = 'credit',
}

export enum LedgerEntryType {
  DEBIT = 'debit',
  CREDIT = 'credit',
}

export enum AuditAction {
  CREATED = 'created',
  UPDATED = 'updated',
  MATCHED = 'matched',
  RECONCILED = 'reconciled',
  DISPUTED = 'disputed',
  REVERSED = 'reversed',
}

export enum ReconciliationResult {
  MATCHED = 'matched',
  PARTIAL_MATCH = 'partial_match',
  NO_MATCH = 'no_match',
  DUPLICATE = 'duplicate',
  DISPUTED = 'disputed',
}
