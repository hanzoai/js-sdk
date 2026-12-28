// sync — strictly typed client for the canonical /v1/sync event-driven control plane.

import { value, type Call } from './answer';

export interface SyncEndpoint {
  connector?: string;
  provider: string;
  locator: string;
}

export interface SyncView {
  id: string;
  kind?: string;
  source: SyncEndpoint;
  target: SyncEndpoint;
  direction?: string;
  trigger?: string;
  actor?: string;
  lastSyncedAt?: string;
  [key: string]: unknown;
}

export interface SyncListOut {
  data: SyncView[];
}

export interface SyncCreateBody {
  kind?: string;
  source: SyncEndpoint;
  target?: SyncEndpoint;
  direction?: string;
  trigger?: string;
  actor?: string;
  run?: boolean;
}

export interface SyncUpdateBody {
  direction?: string;
  trigger?: string;
  actor?: string;
}

export interface SyncQueuedOut {
  queued: boolean;
  id: string;
}

export interface SyncWebhookBody {
  kind: string;
  provider: string;
  locator?: string;
  ref?: string;
  after?: string;
  actor?: string;
  sourceEventId?: string;
  idempotencyKey?: string;
  payload?: Record<string, unknown>;
}

export interface SyncWebhookOut {
  ran: number;
  skipped: number;
}

function asTyped<T>(body: unknown): T {
  return body as T;
}

function seg(id: string): string {
  const s = id.trim();
  if (!s) throw new Error('sync id must be non-empty');
  return encodeURIComponent(s);
}

export class Sync {
  constructor(private readonly call: Call) {}

  /** GET /v1/sync[?refresh=true] */
  async list(opts?: { refresh?: boolean }): Promise<SyncListOut> {
    const reply = await this.call('GET', '/v1/sync', {
      query: { refresh: opts?.refresh ? 'true' : undefined },
    });
    return value(reply, asTyped<SyncListOut>);
  }

  /** GET /v1/sync/:id[?refresh=true] */
  async get(id: string, opts?: { refresh?: boolean }): Promise<SyncView> {
    const reply = await this.call('GET', `/v1/sync/${seg(id)}`, {
      query: { refresh: opts?.refresh ? 'true' : undefined },
    });
    return value(reply, asTyped<SyncView>);
  }

  /** POST /v1/sync */
  async create(body: SyncCreateBody): Promise<SyncView> {
    const reply = await this.call('POST', '/v1/sync', { body });
    return value(reply, asTyped<SyncView>);
  }

  /** PATCH /v1/sync/:id */
  async update(id: string, body: SyncUpdateBody): Promise<SyncView> {
    const reply = await this.call('PATCH', `/v1/sync/${seg(id)}`, { body });
    return value(reply, asTyped<SyncView>);
  }

  /** POST /v1/sync/:id/run */
  async run(id: string): Promise<SyncQueuedOut> {
    const reply = await this.call('POST', `/v1/sync/${seg(id)}/run`, { body: {} });
    return value(reply, asTyped<SyncQueuedOut>);
  }

  /** POST /v1/sync/webhook */
  async webhook(body: SyncWebhookBody): Promise<SyncWebhookOut> {
    const reply = await this.call('POST', '/v1/sync/webhook', { body });
    return value(reply, asTyped<SyncWebhookOut>);
  }

  /** DELETE /v1/sync/:id */
  async delete(id: string): Promise<unknown> {
    const reply = await this.call('DELETE', `/v1/sync/${seg(id)}`);
    return value(reply, asTyped<unknown>);
  }
}
