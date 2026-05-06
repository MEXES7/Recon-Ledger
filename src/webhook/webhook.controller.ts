import {
  Controller,
  Post,
  Body,
  Headers,
  HttpCode,
  HttpStatus,
  UseGuards,
  Logger,
  Req,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiExcludeEndpoint } from '@nestjs/swagger';
import { Request } from 'express';

import { TransactionsService } from '../transactions/transactions.service';
import { WebhookGuard } from './webhook.guard';
import { WebhookNormalizer } from './webhook.normalizer';
import { WebhookProvider } from './webhook-provider.decorator';

@ApiTags('Webhooks')
@Controller('webhooks')
export class WebhookController {
  private readonly logger = new Logger(WebhookController.name);

  constructor(
    private readonly normalizer: WebhookNormalizer,
    private readonly transactionsService: TransactionsService,
  ) {}

  // ── Paystack ─────────────────────────────────────────────────────────────

  @Post('paystack')
  @HttpCode(HttpStatus.OK)
  @UseGuards(WebhookGuard)
  @WebhookProvider('paystack')
  @ApiOperation({ summary: 'Paystack webhook receiver' })
  async paystack(@Body() body: any) {
    console.log('PAYSTACK HIT');
    return this.handleWebhook('paystack', body);
  }

  // ── Stripe ────────────────────────────────────────────────────────────────

  @Post('stripe')
  @HttpCode(HttpStatus.OK)
  @UseGuards(WebhookGuard)
  @WebhookProvider('stripe')
  @ApiOperation({ summary: 'Stripe webhook receiver' })
  async stripe(@Body() body: any) {
    return this.handleWebhook('stripe', body);
  }

  // ── Flutterwave ───────────────────────────────────────────────────────────

  @Post('flutterwave')
  @HttpCode(HttpStatus.OK)
  @UseGuards(WebhookGuard)
  @WebhookProvider('flutterwave')
  @ApiOperation({ summary: 'Flutterwave webhook receiver' })
  async flutterwave(@Body() body: any) {
    return this.handleWebhook('flutterwave', body);
  }

  // ── Shared handler ────────────────────────────────────────────────────────

  private async handleWebhook(provider: string, body: any) {
    this.logger.log(
      `Webhook received from ${provider}: ${body?.event ?? body?.type}`,
    );
    this.logger.log('TYPE:', typeof body);
    this.logger.log('BODY:', body);

    const dto = this.normalizer.normalise(provider, body);

    if (!dto) {
      return { received: true, processed: false };
    }

    const result = await this.transactionsService.ingest(
      dto,
      `webhook:${provider}`,
    );

    this.logger.log(`Webhook ingested: ${result.id} [${result.status}]`);

    return {
      received: true,
      processed: true,
      id: result.id,
      status: result.status,
    };
  }
}
