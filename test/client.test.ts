import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EpicMail, EpicMailError, type BatchEmailOptions, type SendEmailOptions } from '../src/index.ts';

type Seen = { url: URL; init: RequestInit };

/** A client whose fetch records the request and answers with `status` and `body`. */
function client(status: number, body: unknown, seen: Seen[] = []) {
  const fake = (async (url: URL, init: RequestInit) => {
    seen.push({ url, init });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { mail: new EpicMail('ek_test', { baseUrl: 'https://mail.example.test/', fetch: fake }), seen };
}

test('send posts the email with the key, idempotency key and SDK conveniences converted', async () => {
  const { mail, seen } = client(200, { id: 'abc' });
  const at = new Date('2026-12-24T09:00:00Z');
  const result = await mail.emails.send({
    from: 'App <noreply@example.test>', to: 'ada@example.test', subject: 'Hi', text: 'Hello', scheduled_at: at,
    attachments: [{ filename: 'a.txt', content: Buffer.from('hello') }, { filename: 'b.txt', content: 'aGk=' }],
  }, { idempotencyKey: 'order-1' });
  assert.deepEqual(result, { id: 'abc' });
  const { url, init } = seen[0]!;
  assert.equal(url.href, 'https://mail.example.test/api/v1/emails');
  assert.equal(init.method, 'POST');
  const headers = init.headers as Record<string, string>;
  assert.equal(headers.Authorization, 'Bearer ek_test');
  assert.equal(headers['Idempotency-Key'], 'order-1');
  const body = JSON.parse(init.body as string);
  assert.equal(body.scheduled_at, '2026-12-24T09:00:00.000Z');
  assert.deepEqual(body.attachments.map((file: { content: string }) => file.content), ['aGVsbG8=', 'aGk=']);
});

test('list sends only the paging options given, and ids are escaped in paths', async () => {
  const { mail, seen } = client(200, { data: [], has_more: false });
  await mail.emails.list({ limit: 50 });
  assert.equal(seen[0]!.url.search, '?limit=50');
  assert.equal(seen[0]!.init.body, undefined);
  await mail.emails.get('a/b');
  assert.equal(seen[1]!.url.pathname, '/api/v1/emails/a%2Fb');
});

test('reschedule, cancel, domains and webhooks hit the documented routes', async () => {
  const { mail, seen } = client(200, {});
  await mail.emails.reschedule('e1', new Date('2026-12-25T00:00:00Z'));
  await mail.emails.cancel('e1');
  await mail.domains.verify('d1');
  await mail.webhooks.rollSecret('w1');
  await mail.templates.remove('t1');
  assert.deepEqual(seen.map(({ url, init }) => `${init.method} ${url.pathname}`), [
    'PATCH /api/v1/emails/e1', 'POST /api/v1/emails/e1/cancel', 'POST /api/v1/domains/d1/verify', 'POST /api/v1/webhooks/w1/secret', 'DELETE /api/v1/templates/t1',
  ]);
  assert.deepEqual(JSON.parse(seen[0]!.init.body as string), { scheduled_at: '2026-12-25T00:00:00.000Z' });
});

test('API errors become EpicMailError with the API name, status and body', async () => {
  const body = { statusCode: 400, name: 'validation_error', message: '[2]: bad', failed_index: 2, data: [{ id: 'x' }, { id: 'y' }] };
  const { mail } = client(400, body);
  await assert.rejects(mail.emails.batch([{ from: 'a@example.test', to: 'b@example.test', subject: 's', text: 't' }]), (error: unknown) => {
    assert.ok(error instanceof EpicMailError);
    assert.deepEqual([error.statusCode, error.code, error.message, error.body?.failed_index], [400, 'validation_error', '[2]: bad', 2]);
    return true;
  });
});

test('a non-JSON error page and a network failure still give a useful EpicMailError', async () => {
  await assert.rejects(client(502, '<html>Bad gateway</html>').mail.emails.get('x'), { statusCode: 502, code: 'application_error', message: /502: <html>Bad gateway/ });
  const down = new EpicMail('ek_test', { fetch: (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch });
  await assert.rejects(down.emails.get('x'), { statusCode: 0, code: 'network_error', message: /fetch failed/ });
  const slow = new EpicMail('ek_test', { timeout: 10, fetch: ((_url: URL, init: RequestInit) => new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)))) as unknown as typeof fetch });
  await assert.rejects(slow.emails.get('x'), { statusCode: 0, code: 'timeout' });
});

test('a missing key fails at construction, and the base URL falls back to the environment', () => {
  const saved = { ...process.env };
  try {
    delete process.env.EPICMAIL_API_KEY;
    assert.throws(() => new EpicMail(), /EPICMAIL_API_KEY/);
    process.env.EPICMAIL_API_KEY = 'ek_env';
    process.env.EPICMAIL_BASE_URL = 'https://self-hosted.example.test';
    const seen: string[] = [];
    const mail = new EpicMail(undefined, { fetch: (async (url: URL) => { seen.push(url.origin); return new Response('{}'); }) as unknown as typeof fetch });
    return mail.templates.list().then(() => assert.deepEqual(seen, ['https://self-hosted.example.test']));
  } finally {
    process.env = saved;
  }
});

test('types: an email has a template or a body, never both, and batch emails take no attachments', () => {
  const ok: BatchEmailOptions[] = [
    { from: 'a@example.test', to: 'b@example.test', subject: 's', html: '<p>h</p>' },
    { from: 'a@example.test', to: 'b@example.test', template: { id: 't', variables: { n: 1 } } },
  ];
  // @ts-expect-error template and html together
  const both: SendEmailOptions = { from: 'a@example.test', to: 'b@example.test', template: { id: 't' }, html: 'x' };
  // @ts-expect-error attachments in a batch
  const attached: BatchEmailOptions = { from: 'a@example.test', to: 'b@example.test', subject: 's', text: 't', attachments: [] };
  assert.ok(ok && both && attached);
});
