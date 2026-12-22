import { createHmac, timingSafeEqual } from 'node:crypto';
import type { WebhookEvent } from './types.ts';

export class WebhookVerificationError extends Error {
  override readonly name = 'WebhookVerificationError';
}

/**
 * Checks an `EpicMail-Signature` header (`t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body">`)
 * and returns the parsed event. Pass the raw request body exactly as received: re-serialised JSON won't match.
 * Events older than `toleranceSeconds` (default 300) are refused, so a captured request can't be replayed later.
 */
export function verifyWebhook(
  payload: string | Uint8Array,
  signature: string | null | undefined,
  secret: string,
  { toleranceSeconds = 300, now = Math.floor(Date.now() / 1000) }: { toleranceSeconds?: number; now?: number } = {},
): WebhookEvent {
  if (!secret) throw new WebhookVerificationError('Pass the webhook signing secret (whsec_...).');
  if (!signature) throw new WebhookVerificationError('The request has no EpicMail-Signature header.');
  const body = typeof payload === 'string' ? payload : Buffer.from(payload).toString('utf8');
  const parts = new Map(signature.split(',').map((part) => {
    const at = part.indexOf('=');
    return [part.slice(0, at).trim(), part.slice(at + 1).trim()] as const;
  }));
  const timestamp = Number(parts.get('t'));
  const given = parts.get('v1') ?? '';
  if (!Number.isInteger(timestamp) || !/^[0-9a-f]{64}$/i.test(given)) throw new WebhookVerificationError('The EpicMail-Signature header is malformed.');
  if (Math.abs(now - timestamp) > toleranceSeconds) throw new WebhookVerificationError('The event is too old or its clock is off. Check your server time.');
  const expected = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest();
  if (!timingSafeEqual(Buffer.from(given, 'hex'), expected)) throw new WebhookVerificationError('The signature does not match. Check the secret, and pass the raw request body.');
  return JSON.parse(body) as WebhookEvent;
}
