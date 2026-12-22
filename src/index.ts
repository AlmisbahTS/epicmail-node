import type {
  Attachment, BatchEmailOptions, Domain, DomainAction, Email, EmailSummary, ListEmailsOptions, Page, RequestOptions,
  SendEmailOptions, Template, TemplateInput, Webhook, WebhookInput,
} from './types.ts';

export type * from './types.ts';
export { verifyWebhook, WebhookVerificationError } from './webhooks.ts';

export type EpicMailOptions = {
  /** Your EpicMail installation. Defaults to EPICMAIL_BASE_URL, then https://webmail.epickod.com. */
  baseUrl?: string;
  /** Milliseconds before a request is abandoned. Default 30000. */
  timeout?: number;
  /** For tests or custom transports. Defaults to the global fetch. */
  fetch?: typeof fetch;
};

/** An error answer from the API, or a request that never got one (`statusCode` 0). */
export class EpicMailError extends Error {
  override readonly name = 'EpicMailError';
  /** The API's error name, such as `validation_error` or `rate_limit_exceeded`. */
  readonly code: string;
  readonly statusCode: number;
  /** The whole error body; a failed batch adds `failed_index` and the `data` already queued. */
  readonly body: Record<string, unknown> | null;

  constructor(statusCode: number, code: string, message: string, body: Record<string, unknown> | null = null, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.statusCode = statusCode;
    this.code = code;
    this.body = body;
  }
}

type Call = { query?: Record<string, string | number | undefined>; body?: unknown; idempotencyKey?: string };

const base64 = (content: string | Uint8Array) => typeof content === 'string' ? content : Buffer.from(content).toString('base64');

/** Turns the SDK's conveniences (Date, Buffer) into the JSON the API expects. */
function emailBody(email: SendEmailOptions | BatchEmailOptions) {
  const { scheduled_at: at, attachments, ...rest } = email as SendEmailOptions;
  return {
    ...rest,
    ...(at === undefined ? {} : { scheduled_at: at instanceof Date ? at.toISOString() : at }),
    ...(attachments ? { attachments: attachments.map((file: Attachment) => ({ ...file, content: base64(file.content) })) } : {}),
  };
}

const id = (value: string) => encodeURIComponent(value);

export class EpicMail {
  readonly #key: string;
  readonly #baseUrl: string;
  readonly #timeout: number;
  readonly #fetch: typeof fetch;

  constructor(apiKey: string | undefined = process.env.EPICMAIL_API_KEY, options: EpicMailOptions = {}) {
    if (!apiKey) throw new Error('Pass an EpicMail API key, or set EPICMAIL_API_KEY.');
    this.#key = apiKey;
    this.#baseUrl = (options.baseUrl ?? process.env.EPICMAIL_BASE_URL ?? 'https://webmail.epickod.com').replace(/\/+$/, '');
    this.#timeout = options.timeout ?? 30_000;
    this.#fetch = options.fetch ?? globalThis.fetch;
  }

  readonly emails = {
    send: (email: SendEmailOptions, options: RequestOptions = {}) =>
      this.request<{ id: string }>('POST', '/api/v1/emails', { body: emailBody(email), ...options }),
    /** Up to 100 emails, queued in order. If one fails, the error's `body` has `failed_index` and the ids already queued. */
    batch: (emails: BatchEmailOptions[], options: RequestOptions = {}) =>
      this.request<{ data: { id: string }[] }>('POST', '/api/v1/emails/batch', { body: emails.map(emailBody), ...options }),
    get: (emailId: string) => this.request<Email>('GET', `/api/v1/emails/${id(emailId)}`),
    list: (options: ListEmailsOptions = {}) => this.request<Page<EmailSummary>>('GET', '/api/v1/emails', { query: options }),
    reschedule: (emailId: string, scheduledAt: string | Date) =>
      this.request<{ id: string; status: 'scheduled'; scheduled_at: string }>('PATCH', `/api/v1/emails/${id(emailId)}`, { body: { scheduled_at: scheduledAt instanceof Date ? scheduledAt.toISOString() : scheduledAt } }),
    cancel: (emailId: string) => this.request<{ id: string; status: 'cancelled' }>('POST', `/api/v1/emails/${id(emailId)}/cancel`),
  };

  readonly templates = {
    create: (template: TemplateInput) => this.request<Template>('POST', '/api/v1/templates', { body: template }),
    list: () => this.request<{ data: Template[] }>('GET', '/api/v1/templates'),
    get: (templateId: string) => this.request<Template>('GET', `/api/v1/templates/${id(templateId)}`),
    update: (templateId: string, changes: Partial<TemplateInput>) => this.request<Template>('PATCH', `/api/v1/templates/${id(templateId)}`, { body: changes }),
    remove: (templateId: string) => this.request<{ id: string; deleted: true }>('DELETE', `/api/v1/templates/${id(templateId)}`),
  };

  /** Needs a full access key. */
  readonly domains = {
    create: (domain: string) => this.request<Domain>('POST', '/api/v1/domains', { body: { domain } }),
    list: () => this.request<Domain[]>('GET', '/api/v1/domains'),
    get: (domainId: string) => this.request<Domain>('GET', `/api/v1/domains/${id(domainId)}`),
    /** submit, verify, enable-receiving, activate, suspend or resume. */
    action: (domainId: string, action: DomainAction) => this.request<Domain>('POST', `/api/v1/domains/${id(domainId)}/${action}`),
    verify: (domainId: string) => this.domains.action(domainId, 'verify'),
    remove: (domainId: string) => this.request<{ id: string; removed: true }>('DELETE', `/api/v1/domains/${id(domainId)}`),
  };

  /** Needs a full access key. */
  readonly webhooks = {
    /** The signing secret is in the answer, once. */
    create: (webhook: WebhookInput) => this.request<{ webhook: Webhook; secret: string }>('POST', '/api/v1/webhooks', { body: webhook }),
    list: () => this.request<{ webhooks: Webhook[]; mailboxes: { id: string; address: string }[] }>('GET', '/api/v1/webhooks'),
    get: (webhookId: string) => this.request<Webhook>('GET', `/api/v1/webhooks/${id(webhookId)}`),
    update: (webhookId: string, changes: Partial<WebhookInput> & { enabled?: boolean }) => this.request<Webhook>('PATCH', `/api/v1/webhooks/${id(webhookId)}`, { body: changes }),
    rollSecret: (webhookId: string) => this.request<{ secret: string; secretHint: string }>('POST', `/api/v1/webhooks/${id(webhookId)}/secret`),
    remove: (webhookId: string) => this.request<{ id: string; deleted: true }>('DELETE', `/api/v1/webhooks/${id(webhookId)}`),
  };

  /** Any endpoint, for ones this version of the SDK doesn't wrap yet. */
  async request<T>(method: string, path: string, { query, body, idempotencyKey }: Call = {}): Promise<T> {
    const url = new URL(this.#baseUrl + path);
    for (const [name, value] of Object.entries(query ?? {})) if (value !== undefined) url.searchParams.set(name, String(value));
    const headers: Record<string, string> = { Authorization: `Bearer ${this.#key}`, 'User-Agent': 'epicmail-node/0.1.0' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

    let response: Response;
    try {
      response = await this.#fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(this.#timeout) });
    } catch (error) {
      const timedOut = (error as Error)?.name === 'TimeoutError';
      throw new EpicMailError(0, timedOut ? 'timeout' : 'network_error', timedOut ? `EpicMail did not answer within ${this.#timeout} ms.` : `Could not reach EpicMail: ${(error as Error)?.message ?? error}`, null, error);
    }
    const text = await response.text();
    let json: unknown = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* a proxy's HTML error page */ }
    if (response.ok) return json as T;
    const error = (json && typeof json === 'object' ? json : null) as Record<string, unknown> | null;
    throw new EpicMailError(
      response.status,
      typeof error?.name === 'string' ? error.name : 'application_error',
      typeof error?.message === 'string' ? error.message : `EpicMail answered ${response.status}${text ? `: ${text.slice(0, 200)}` : ''}`,
      error,
    );
  }
}
