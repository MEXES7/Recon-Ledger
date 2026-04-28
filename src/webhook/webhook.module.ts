import { Module } from '@nestjs/common';

import { WebhookController } from './webhook.controller';
import { WebhookNormalizer } from './webhook.normalizer';
import { WebhookGuard } from './webhook.guard';
import { TransactionsModule } from '../transactions/transactions.module';

@Module({
  imports: [TransactionsModule],
  controllers: [WebhookController],
  providers: [WebhookNormalizer, WebhookGuard],
})
export class WebhookModule {}
