// post — strictly typed client for the canonical /v1/post publishing API.

import { value, type Call } from './answer';

export interface PostItem {
  id: string;
  content: string;
  channel: string;
  status: string;
  scheduleAt: number;
  media: string[];
  accountId?: string;
  externalId?: string;
  error?: string;
  externalGroup?: string;
  releaseUrl?: string;
  createdAt?: number;
  updatedAt?: number;
}

export interface PostListOut {
  data: PostItem[];
}

export interface PostListOpts {
  status?: string;
  channel?: string;
  accountId?: string;
  group?: string;
  limit?: number;
}

export interface PostCreateBody {
  content: string;
  channel?: string;
  channels?: string[];
  accountId?: string;
  accountIds?: string[];
  group?: string;
  status?: string;
  scheduleAt?: number;
  media?: string[];
  idempotencyKey?: string;
}

export interface PostCreateOut extends PostItem {
  posts?: PostItem[];
  existing?: string[];
}

export interface PostUpdateBody {
  content?: string;
  channel?: string;
  status?: string;
  scheduleAt?: number;
  media?: string[];
  accountId?: string;
}

export interface PostChannel {
  id: string;
  provider?: string;
  identifier?: string;
  name?: string;
  handle?: string;
  group?: string;
}

export interface PostChannelsOut {
  data?: PostChannel[];
  channels?: PostChannel[];
}

export interface PostAnalyticsOut {
  id?: string;
  status?: string;
  releaseUrl?: string;
  impressions?: number;
  metrics?: unknown[];
  [key: string]: unknown;
}

function asTyped<T>(body: unknown): T {
  return body as T;
}

function seg(id: string): string {
  const s = id.trim();
  if (!s) throw new Error('post id must be non-empty');
  return encodeURIComponent(s);
}

export class Post {
  constructor(private readonly call: Call) {}

  /** GET /v1/post */
  async list(opts?: PostListOpts): Promise<PostListOut> {
    const reply = await this.call('GET', '/v1/post', {
      query: {
        status: opts?.status,
        channel: opts?.channel,
        accountId: opts?.accountId,
        group: opts?.group,
        limit: opts?.limit,
      },
    });
    return value(reply, asTyped<PostListOut>);
  }

  /** POST /v1/post */
  async create(body: PostCreateBody): Promise<PostCreateOut> {
    const reply = await this.call('POST', '/v1/post', { body });
    return value(reply, asTyped<PostCreateOut>);
  }

  /** GET /v1/post/channels */
  async channels(): Promise<PostChannelsOut> {
    const reply = await this.call('GET', '/v1/post/channels');
    return value(reply, asTyped<PostChannelsOut>);
  }

  /** GET /v1/post/:id */
  async get(id: string): Promise<PostItem> {
    const reply = await this.call('GET', `/v1/post/${seg(id)}`);
    return value(reply, asTyped<PostItem>);
  }

  /** PATCH /v1/post/:id */
  async update(id: string, body: PostUpdateBody): Promise<PostItem> {
    const reply = await this.call('PATCH', `/v1/post/${seg(id)}`, { body });
    return value(reply, asTyped<PostItem>);
  }

  /** PUT /v1/post/:id */
  async replace(id: string, body: PostUpdateBody & { content: string }): Promise<PostItem> {
    const reply = await this.call('PUT', `/v1/post/${seg(id)}`, { body });
    return value(reply, asTyped<PostItem>);
  }

  /** POST /v1/post/:id/publish */
  async publish(id: string): Promise<PostItem> {
    const reply = await this.call('POST', `/v1/post/${seg(id)}/publish`, { body: {} });
    return value(reply, asTyped<PostItem>);
  }

  /** GET /v1/post/:id/analytics */
  async analytics(id: string, opts?: { days?: number }): Promise<PostAnalyticsOut> {
    const reply = await this.call('GET', `/v1/post/${seg(id)}/analytics`, {
      query: { days: opts?.days },
    });
    return value(reply, asTyped<PostAnalyticsOut>);
  }

  /** DELETE /v1/post/:id */
  async delete(id: string): Promise<unknown> {
    const reply = await this.call('DELETE', `/v1/post/${seg(id)}`);
    return value(reply, asTyped<unknown>);
  }
}
