import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { verifyWebhook, WebhookVerificationError } from '../src/index.ts';

// The server's signatureHeader (epickod-mail lib/mail-webhooks.ts), copied so a format change fails here.
const sign = (secret: string, body: string, t: number) => `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;

const secret = 'whsec_test';
const body = JSON.stringify({ id: 'evt_1', type: 'email.delivered', createdAt: '2026-12-22T09:00:00.000Z', data: { id: 'e1' } });
const now = 1_800_000_000;

test('a correctly signed event is returned parsed, from a string or raw bytes', () => {
  assert.equal(verifyWebhook(body, sign(secret, body, now), secret, { now }).type, 'email.delivered');
  assert.equal(verifyWebhook(Buffer.from(body), sign(secret, body, now - 299), secret, { now }).id, 'evt_1');
});

test('a wrong secret, changed body, old timestamp or bad header is refused', () => {
  const refused = (fn: () => unknown, message: RegExp) => assert.throws(fn, (error: unknown) => error instanceof WebhookVerificationError && message.test(error.message));
  refused(() => verifyWebhook(body, sign('whsec_other', body, now), secret, { now }), /does not match/);
  refused(() => verifyWebhook(body.replace('e1', 'e2'), sign(secret, body, now), secret, { now }), /does not match/);
  refused(() => verifyWebhook(body, sign(secret, body, now - 301), secret, { now }), /too old/);
  refused(() => verifyWebhook(body, sign(secret, body, now + 301), secret, { now }), /too old/);
  refused(() => verifyWebhook(body, 't=abc,v1=00', secret, { now }), /malformed/);
  refused(() => verifyWebhook(body, null, secret, { now }), /no EpicMail-Signature/);
  refused(() => verifyWebhook(body, sign(secret, body, now), '', { now }), /signing secret/);
});
