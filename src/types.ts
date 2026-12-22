// Field names match the HTTP API exactly, so the API reference applies as written.

export type Tag = { name: string; value: string };

export type Attachment = {
  filename: string;
  /** A Buffer or Uint8Array is base64-encoded for you; a string must already be base64. */
  content: string | Uint8Array;
  content_type?: string;
};

type EmailBase = {
  /** `"Name <address@yourdomain>"` or a bare address at the API key's domain. */
  from: string;
  to: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  reply_to?: string | string[];
  /** Up to 30 days ahead. A Date is sent as an ISO 8601 string. */
  scheduled_at?: string | Date;
  headers?: Record<string, string>;
  tags?: Tag[];
  /** Track opens and clicks. */
  tracking?: boolean;
  attachments?: Attachment[];
};

export type SendEmailOptions = EmailBase & (
  | { subject: string; html?: string; text?: string; template?: never }
  | { template: { id: string; variables?: Record<string, string | number> }; subject?: string; html?: never; text?: never }
);

/** Batch emails cannot carry attachments. */
export type BatchEmailOptions = SendEmailOptions extends infer T ? T extends unknown ? Omit<T, 'attachments'> & { attachments?: never } : never : never;

export type RequestOptions = {
  /** Retrying with the same key never sends twice. See the Idempotency page of the API reference. */
  idempotencyKey?: string;
};

export type EmailStatus = 'queued' | 'scheduled' | 'sending' | 'uncertain' | 'sent' | 'delivery_delayed' | 'delivered' | 'opened' | 'clicked' | 'failed' | 'bounced' | 'suppressed' | 'complained' | 'cancelled' | (string & {});

export type EmailSummary = {
  id: string;
  from: string;
  to: string[];
  cc: string[];
  bcc: string[];
  reply_to: string[];
  subject: string;
  status: EmailStatus;
  created_at: string;
  scheduled_at: string | null;
  sent_at: string | null;
  last_error: string | null;
  tags: Tag[];
};

export type Email = EmailSummary & {
  html: string;
  text: string;
  suppressed_recipients: string[];
  events: { type: string; at: string }[];
};

export type ListEmailsOptions = {
  /** 1 to 100, default 20. */
  limit?: number;
  /** The last id of the previous page. */
  after?: string;
};

export type Page<T> = { data: T[]; has_more: boolean };

export type Template = {
  id: string;
  name: string;
  subject: string;
  html?: string;
  text?: string;
  variables: string[];
  created_at: string;
  updated_at: string;
};

export type TemplateInput = { name: string; subject: string; html?: string; text?: string };

export type DomainStatus = 'draft' | 'pending_dns' | 'verified' | 'active' | 'degraded' | 'suspended';

export type DnsRecord = { type: string; name: string; value: string; status?: string; [key: string]: unknown };

export type Domain = {
  id: string;
  domain: string;
  status: DomainStatus;
  records: DnsRecord[];
  canActivate: boolean;
  activatedAt: string | null;
  lastCheckedAt: string | null;
  nextCheckAt: string | null;
  createdAt: string;
  [key: string]: unknown;
};

export type DomainAction = 'submit' | 'verify' | 'enable-receiving' | 'activate' | 'suspend' | 'resume';

export type WebhookEventType =
  | 'email.received' | 'email.sent' | 'email.delivered' | 'email.delivery_delayed' | 'email.bounced'
  | 'email.complained' | 'email.failed' | 'email.opened' | 'email.clicked';

export type Webhook = {
  id: string;
  url: string;
  description: string;
  events: WebhookEventType[];
  mailboxIds: string[];
  secretHint: string;
  enabled: boolean;
  disabledReason: string | null;
  consecutiveFailures: number;
  createdAt: string;
};

export type WebhookInput = { url: string; events: WebhookEventType[]; mailboxIds?: string[]; description?: string };

/** An event as EpicMail posts it to your webhook endpoint. */
export type WebhookEvent = {
  id: string;
  type: WebhookEventType | 'webhook.test';
  createdAt: string;
  data: Record<string, unknown>;
};
