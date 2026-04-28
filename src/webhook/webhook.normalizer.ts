import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { IngestTransactionDto } from '../transactions/dto/ingest-transaction.dto';
import { PaymentSource, TransactionType } from '../common/enums';

/**
 * Maps raw webhook payloads from each provider into IngestTransactionDto.
 * Add new providers here by implementing a new normalise* method and
 * registering it in normalise().
 */
@Injectable()
export class WebhookNormalizer {
  private readonly logger = new Logger(WebhookNormalizer.name);

  normalise(provider: string, body: any): IngestTransactionDto | null {
    switch (provider.toLowerCase()) {
      case 'paystack':
        return this.normalisePaystack(body);
      case 'stripe':
        return this.normaliseStripe(body);
      case 'flutterwave':
        return this.normaliseFlutterwave(body);
      default:
        throw new BadRequestException(`Unsupported provider: ${provider}`);
    }
  }

  // ── Paystack ────────────────────────────────────────────────────────────
  // Paystack sends charge.success, transfer.success, etc.
  // Amount is in kobo (smallest unit) → convert to major unit
  private normalisePaystack(body: any): IngestTransactionDto | null {
    const event: string = body?.event ?? '';
    const data = body?.data ?? {};

    if (!event.startsWith('charge.') && !event.startsWith('transfer.')) {
      this.logger.log(`Paystack: skipping event ${event}`);
      return null; // caller should return 200 and skip ingestion
    }

    const amountMajor = (Number(data.amount ?? 0) / 100).toFixed(6);

    return {
      source: PaymentSource.PAYSTACK,
      sourceTxId: String(data.id ?? data.reference),
      amount: amountMajor,
      currency: (data.currency ?? 'NGN').toUpperCase(),
      txType: event.startsWith('transfer.')
        ? TransactionType.DEBIT
        : TransactionType.CREDIT,
      description: data.narration ?? data.message ?? event,
      reference: data.reference ?? '',
      txDate: data.paid_at ?? data.created_at ?? new Date().toISOString(),
      rawPayload: body,
    };
  }

  // ── Stripe ──────────────────────────────────────────────────────────────
  // Stripe sends payment_intent.succeeded, charge.refunded, etc.
  // Amount is in cents → convert to major unit
  private normaliseStripe(body: any): IngestTransactionDto | null {
    const type: string = body?.type ?? '';
    const obj = body?.data?.object ?? {};

    const supported = [
      'payment_intent.succeeded',
      'charge.succeeded',
      'charge.refunded',
      'payment_intent.payment_failed',
    ];

    if (!supported.includes(type)) {
      this.logger.log(`Stripe: skipping event ${type}`);
      return null;
    }

    const isRefund = type === 'charge.refunded';
    const amountField = isRefund ? obj.amount_refunded : obj.amount;
    const amountMajor = (Number(amountField ?? 0) / 100).toFixed(6);

    return {
      source: PaymentSource.STRIPE,
      sourceTxId: String(obj.id),
      amount: amountMajor,
      currency: (obj.currency ?? 'USD').toUpperCase(),
      txType: isRefund ? TransactionType.DEBIT : TransactionType.CREDIT,
      description: obj.description ?? type,
      reference: obj.metadata?.order_id ?? obj.payment_intent ?? obj.id,
      txDate: obj.created
        ? new Date(obj.created * 1000).toISOString()
        : new Date().toISOString(),
      rawPayload: body,
    };
  }

  // ── Flutterwave ─────────────────────────────────────────────────────────
  // Flutterwave sends charge.completed, transfer.completed, etc.
  // Amount is already in major unit
  private normaliseFlutterwave(body: any): IngestTransactionDto | null {
    const event: string = body?.event ?? '';
    const data = body?.data ?? {};

    if (!['charge.completed', 'transfer.completed'].includes(event)) {
      this.logger.log(`Flutterwave: skipping event ${event}`);
      return null;
    }

    const isTransfer = event === 'transfer.completed';

    return {
      source: PaymentSource.FLUTTERWAVE,
      sourceTxId: String(data.id),
      amount: Number(data.amount ?? 0).toFixed(6),
      currency: (data.currency ?? 'NGN').toUpperCase(),
      txType: isTransfer ? TransactionType.DEBIT : TransactionType.CREDIT,
      description: data.narration ?? data.payment_type ?? event,
      reference: data.tx_ref ?? data.flw_ref ?? '',
      txDate: data.created_at ?? new Date().toISOString(),
      rawPayload: body,
    };
  }
}
