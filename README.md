# @epickod/epicmail

The Node.js client for the [EpicMail Sending API](https://webmail.epickod.com/docs/api). It has no runtime dependencies and needs Node.js 20.19 or newer.

```bash
npm install @epickod/epicmail
```

## Send an email

```js
import { EpicMail } from '@epickod/epicmail';

const epicmail = new EpicMail(process.env.EPICMAIL_API_KEY);

const { id } = await epicmail.emails.send({
  from: 'My App <noreply@yourdomain.com>',
  to: 'ada@example.com',
  subject: 'Reset your password',
  html: '<p>Click <a href="https://myapp.example/reset">here</a> to reset it.</p>',
});
```

Create an API key in the EpicMail admin console under **API keys**. Called with no arguments, `new EpicMail()` reads the key from `EPICMAIL_API_KEY`.

If you run your own EpicMail installation, pass its address:

```js
const epicmail = new EpicMail(key, { baseUrl: 'https://mail.yourcompany.com' });
```

`EPICMAIL_BASE_URL` works too. Without either, requests go to `https://webmail.epickod.com`.

Field names match the [API reference](https://webmail.epickod.com/docs/api) exactly (`reply_to`, `scheduled_at` and so on), so you can follow the docs as written. The SDK adds two shortcuts: `scheduled_at` accepts a `Date`, and attachment `content` accepts a `Buffer`, which is base64-encoded for you.

## Emails

```js
// Later, with an attachment. Retrying with the same idempotency key never sends twice.
await epicmail.emails.send({
  from: 'billing@yourdomain.com',
  to: ['ada@example.com'],
  subject: 'Your invoice',
  text: 'Your invoice is attached.',
  scheduled_at: new Date(Date.now() + 60 * 60 * 1000),
  attachments: [{ filename: 'invoice.pdf', content: await readFile('invoice.pdf') }],
  tags: [{ name: 'kind', value: 'invoice' }],
}, { idempotencyKey: `invoice-${invoiceId}` });

await epicmail.emails.batch([{ ... }, { ... }]);            // up to 100, no attachments
await epicmail.emails.get(id);                              // status and delivery events
await epicmail.emails.list({ limit: 50, after: lastId });  // newest first
await epicmail.emails.reschedule(id, new Date('2026-12-24T09:00:00Z'));
await epicmail.emails.cancel(id);
```

## Templates

```js
const template = await epicmail.templates.create({
  name: 'Password reset',
  subject: 'Reset your password, {{first_name}}',
  html: '<p>Hi {{first_name}}, <a href="{{reset_url}}">reset your password</a>.</p>',
});

await epicmail.emails.send({
  from: 'noreply@yourdomain.com',
  to: 'ada@example.com',
  template: { id: template.id, variables: { first_name: 'Ada', reset_url: url } },
});
```

`templates.list()`, `get(id)`, `update(id, changes)` and `remove(id)` work as their names say.

## Domains and webhooks

These need a full access key. A sending key gets a `403` with the code `restricted_api_key`.

```js
const domain = await epicmail.domains.create('mail.yourdomain.com');
await epicmail.domains.action(domain.id, 'submit');   // returns the DNS records to publish
await epicmail.domains.verify(domain.id);
await epicmail.domains.action(domain.id, 'activate');

const { webhook, secret } = await epicmail.webhooks.create({
  url: 'https://myapp.example/epicmail-events',
  events: ['email.delivered', 'email.bounced'],
});
```

Store `secret` straight away: it is only returned once. `webhooks.rollSecret(id)` replaces it.

## Verify webhook events

Pass the raw request body. A body that was parsed and serialised again won't match the signature.

```js
import express from 'express';
import { verifyWebhook } from '@epickod/epicmail';

app.post('/epicmail-events', express.raw({ type: 'application/json' }), (req, res) => {
  let event;
  try {
    event = verifyWebhook(req.body, req.get('EpicMail-Signature'), process.env.EPICMAIL_WEBHOOK_SECRET);
  } catch {
    return res.sendStatus(400);
  }
  if (event.type === 'email.bounced') { /* ... */ }
  res.sendStatus(200);
});
```

Events signed more than five minutes ago are refused, so a captured request can't be replayed later. Change the window with `{ toleranceSeconds }`.

## Errors

A failed request throws an `EpicMailError`:

```js
import { EpicMailError } from '@epickod/epicmail';

try {
  await epicmail.emails.send(email);
} catch (error) {
  if (error instanceof EpicMailError && error.code === 'rate_limit_exceeded') {
    // try again later
  }
  throw error;
}
```

| Property | Meaning |
|---|---|
| `statusCode` | The HTTP status, or `0` when EpicMail could not be reached or did not answer in time |
| `code` | The API's error name, such as `validation_error`, or `network_error` and `timeout` |
| `message` | What went wrong, in words you can log |
| `body` | The full error answer. A failed batch includes `failed_index` and the `data` already queued |

Requests time out after 30 seconds. Change this with `{ timeout }` in milliseconds. The SDK does not retry on its own; send an `idempotencyKey` and you can retry safely.

## Other endpoints

`epicmail.request(method, path, { query, body, idempotencyKey })` calls any endpoint with your key, including ones added after this version.
