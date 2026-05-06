import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import * as crypto from 'crypto';
import { Request } from 'express';

export const WEBHOOK_PROVIDER_KEY = 'webhookProvider';

export type WebhookProvider = 'paystack' | 'stripe' | 'flutterwave';

@Injectable()
export class WebhookGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const provider = this.reflector.get<WebhookProvider>(
      WEBHOOK_PROVIDER_KEY,
      context.getHandler(),
    );

    if (!provider) return true; // no guard metadata → skip

    const req = context.switchToHttp().getRequest<Request>();

    switch (provider) {
      case 'paystack':
        return this.verifyPaystack(req);
      case 'stripe':
        return this.verifyStripe(req);
      case 'flutterwave':
        return this.verifyFlutterwave(req);
      default:
        throw new UnauthorizedException('Unknown webhook provider');
    }
  }

  // ── Paystack ────────────────────────────────────────────────────────────
  // HMAC-SHA512 of raw body, compared to x-paystack-signature header
  // private verifyPaystack(req: Request): boolean {
  //   const secret = process.env.PAYSTACK_SECRET_KEY ?? '';
  //   const signature = req.headers['x-paystack-signature'] as string;
  //   const rawBody = (req as any).rawBody as Buffer;

  //   if (!signature || !rawBody) {
  //     throw new UnauthorizedException('Paystack: missing signature or body');
  //   }

  //   const hash = crypto
  //     .createHmac('sha512', secret)
  //     .update(rawBody)
  //     .digest('hex');

  //   if (hash !== signature) {
  //     throw new UnauthorizedException('Paystack: invalid signature');
  //   }

  //   return true;
  // }

  private verifyPaystack(req: Request): boolean {
    console.log('HEADERS:', req.headers);
    console.log('BODY:', req.body);
    console.log('RAW:', (req as any).rawBody);

    return true;
  }
  // ── Stripe ──────────────────────────────────────────────────────────────

  private verifyStripe(req: Request): boolean {
    const secret = process.env.STRIPE_WEBHOOK_SECRET ?? '';
    const sigHeader = req.headers['stripe-signature'] as string;
    const rawBody = (req as any).rawBody as Buffer;

    if (!sigHeader || !rawBody) {
      throw new UnauthorizedException('Stripe: missing signature or body');
    }

    const parts = Object.fromEntries(
      sigHeader.split(',').map((p) => p.split('=')),
    );
    const timestamp = parts['t'];
    const v1Signature = parts['v1'];

    if (!timestamp || !v1Signature) {
      throw new UnauthorizedException('Stripe: malformed signature header');
    }

    const signedPayload = `${timestamp}.${rawBody.toString('utf8')}`;
    const expected = crypto
      .createHmac('sha256', secret)
      .update(signedPayload)
      .digest('hex');

    // Timing-safe compare to prevent timing attacks
    const expectedBuf = Buffer.from(expected, 'hex');
    const receivedBuf = Buffer.from(v1Signature, 'hex');

    if (
      expectedBuf.length !== receivedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, receivedBuf)
    ) {
      throw new UnauthorizedException('Stripe: invalid signature');
    }

    // Reject webhooks older than 5 minutes
    const tolerance = 300; // seconds
    if (Math.abs(Date.now() / 1000 - Number(timestamp)) > tolerance) {
      throw new UnauthorizedException('Stripe: webhook timestamp too old');
    }

    return true;
  }

  // ── Flutterwave ─────────────────────────────────────────────────────────
  // Flutterwave sends verif-hash header which is a plain secret string
  private verifyFlutterwave(req: Request): boolean {
    const secret = process.env.FLUTTERWAVE_WEBHOOK_SECRET;
    const hash = req.headers['verif-hash'] as string;

    if (!hash) {
      throw new UnauthorizedException('Flutterwave: missing verif-hash header');
    }

    if (hash !== secret) {
      throw new UnauthorizedException('Flutterwave: invalid hash');
    }

    return true;
  }
}
