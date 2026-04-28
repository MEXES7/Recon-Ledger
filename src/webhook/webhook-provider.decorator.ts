import { SetMetadata } from '@nestjs/common';
import {
  WEBHOOK_PROVIDER_KEY,
  WebhookProvider as WebhookProviderType,
} from './webhook.guard';

export const WebhookProvider = (provider: WebhookProviderType) =>
  SetMetadata(WEBHOOK_PROVIDER_KEY, provider);
