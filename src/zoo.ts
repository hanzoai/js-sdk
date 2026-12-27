// zoo — typed client for the /v1/zoo/* Global AI Zoo API.
//
// Covers all 10 canonical AI species (zen 1–8, kai, enso, sekai, jin, satori,
// zoo, search, guard, agents), durable generation management mutations,
// event-driven Server-Sent Events (/v1/zoo/stream, zero polling), and the
// dashboard URL.

import { Fault, value, type Call, type Query } from './answer';
import type {
  ChainOut,
  ClaimLeaseBody,
  CommonsArtifact,
  CommonsOpts,
  CommonsOut,
  ConfirmAuditBody,
  DatasetsOpts,
  DatasetsOut,
  FamiliesOpts,
  FamiliesOut,
  FamilyDetailOut,
  FederatedOut,
  GenerationDetailOut,
  HealthOut,
  LeaseOut,
  MemoryBank,
  MemoryBanksOpts,
  MemoryBanksOut,
  ModelDetailOut,
  ModelsOpts,
  ModelsOut,
  OverviewOut,
  PostUpdateBody,
  PostUpdateOut,
  RecordAuditBody,
  ReleaseIndexOpts,
  ReleaseIndexOut,
  ReleaseLeaseBody,
  RenewLeaseBody,
  RunsOpts,
  RunsOut,
  ScopeOpts,
  StreamOpts,
  UpdateGenerationBody,
  UpdatesOpts,
  UpdatesOut,
  WeightAuditOut,
  ZooStreamEvent,
} from './zoo-types';

export * from './zoo-types';

// ── Transport contract & SSE parser ──────────────────────────────────────────

export interface ZooTransport {
  readonly base: string;
  readonly call: Call;
  readonly stream: (path: string, query?: Query, signal?: AbortSignal) => Promise<Response>;
}

function scopeQuery(opts?: ScopeOpts): Query {
  return {
    org: opts?.org,
    include_private: opts?.includePrivate,
  };
}

function asTyped<T>(body: unknown): T {
  return body as T;
}

function parseSSEData(raw: string): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

/**
 * Incremental WHATWG Server-Sent Events parser over a Fetch Response stream.
 * Handles multi-line `data:`, CRLF/CR/LF line endings, comments, and UTF-8
 * code points split across chunk boundaries with zero polling.
 */
async function* parseSSEStream(res: Response): AsyncGenerator<ZooStreamEvent, void, unknown> {
  const body = res.body;
  if (!body) return;

  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let eventName = '';
  let dataLines: string[] = [];
  let lastId: string | undefined;
  let retry: number | undefined;

  const dispatch = (): ZooStreamEvent | undefined => {
    if (dataLines.length === 0 && !eventName) return undefined;
    const rawData = dataLines.join('\n');
    const event = eventName || 'message';
    eventName = '';
    dataLines = [];
    if (rawData === '[DONE]') return undefined;
    const out: ZooStreamEvent = {
      event,
      data: parseSSEData(rawData),
      rawData,
    };
    if (lastId !== undefined) out.id = lastId;
    if (retry !== undefined) out.retry = retry;
    return out;
  };

  const processLine = (line: string): ZooStreamEvent | undefined => {
    if (line === '') return dispatch();
    if (line.startsWith(':')) return undefined;
    const idx = line.indexOf(':');
    const field = idx === -1 ? line : line.slice(0, idx);
    let val = idx === -1 ? '' : line.slice(idx + 1);
    if (val.startsWith(' ')) val = val.slice(1);
    if (field === 'event') eventName = val;
    else if (field === 'data') dataLines.push(val);
    else if (field === 'id' && !val.includes('\0')) lastId = val;
    else if (field === 'retry' && /^\d+$/.test(val)) retry = Number(val);
    return undefined;
  };

  try {
    while (true) {
      const { value: chunk, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(chunk, { stream: true }).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      let nl = buffer.indexOf('\n');
      while (nl !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        const ev = processLine(line);
        if (ev) yield ev;
        nl = buffer.indexOf('\n');
      }
    }
    const tail = decoder.decode().replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    if (tail) buffer += tail;
    if (buffer) {
      for (const line of buffer.split('\n')) {
        const ev = processLine(line);
        if (ev) yield ev;
      }
    }
    const final = dispatch();
    if (final) yield final;
  } finally {
    reader.releaseLock();
  }
}

// ── Zoo client resource ──────────────────────────────────────────────────────

export class Zoo {
  constructor(private readonly transport: ZooTransport) {}

  /** GET /v1/zoo/overview */
  async overview(opts?: ScopeOpts): Promise<OverviewOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/overview', {
      query: scopeQuery(opts),
    });
    return value(reply, asTyped<OverviewOut>);
  }

  /** GET /v1/zoo/families */
  async families(opts?: FamiliesOpts): Promise<FamiliesOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/families', {
      query: {
        ...scopeQuery(opts),
        species: opts?.species,
        family: opts?.family,
        q: opts?.q,
      },
    });
    return value(reply, asTyped<FamiliesOut>);
  }

  /** GET /v1/zoo/families/:family */
  async family(family: string, opts?: ScopeOpts): Promise<FamilyDetailOut> {
    const reply = await this.transport.call(
      'GET',
      `/v1/zoo/families/${encodeURIComponent(family)}`,
      { query: scopeQuery(opts) },
    );
    return value(reply, asTyped<FamilyDetailOut>);
  }

  /** GET /v1/zoo/families/:family/generations/:gen */
  async generation(family: string, gen: string, opts?: ScopeOpts): Promise<GenerationDetailOut> {
    const reply = await this.transport.call(
      'GET',
      `/v1/zoo/families/${encodeURIComponent(family)}/generations/${encodeURIComponent(gen)}`,
      { query: scopeQuery(opts) },
    );
    return value(reply, asTyped<GenerationDetailOut>);
  }

  /** PUT /v1/zoo/families/:family/generations/:gen */
  async updateGeneration(
    family: string,
    gen: string,
    body: UpdateGenerationBody,
  ): Promise<GenerationDetailOut> {
    const reply = await this.transport.call(
      'PUT',
      `/v1/zoo/families/${encodeURIComponent(family)}/generations/${encodeURIComponent(gen)}`,
      { body },
    );
    return value(reply, asTyped<GenerationDetailOut>);
  }

  /** POST /v1/zoo/families/:family/generations/:gen/updates */
  async postUpdate(family: string, gen: string, body: PostUpdateBody): Promise<PostUpdateOut> {
    const reply = await this.transport.call(
      'POST',
      `/v1/zoo/families/${encodeURIComponent(family)}/generations/${encodeURIComponent(gen)}/updates`,
      { body },
    );
    return value(reply, asTyped<PostUpdateOut>);
  }

  /** POST /v1/zoo/families/:family/generations/:gen/claim */
  async claim(family: string, gen: string, body: ClaimLeaseBody = {}): Promise<LeaseOut> {
    const reply = await this.transport.call(
      'POST',
      `/v1/zoo/families/${encodeURIComponent(family)}/generations/${encodeURIComponent(gen)}/claim`,
      { body },
    );
    return value(reply, asTyped<LeaseOut>);
  }

  /** POST /v1/zoo/families/:family/generations/:gen/renew */
  async renew(family: string, gen: string, body: RenewLeaseBody): Promise<LeaseOut> {
    const reply = await this.transport.call(
      'POST',
      `/v1/zoo/families/${encodeURIComponent(family)}/generations/${encodeURIComponent(gen)}/renew`,
      { body },
    );
    return value(reply, asTyped<LeaseOut>);
  }

  /** POST /v1/zoo/families/:family/generations/:gen/release */
  async release(family: string, gen: string, body: ReleaseLeaseBody = {}): Promise<LeaseOut> {
    const reply = await this.transport.call(
      'POST',
      `/v1/zoo/families/${encodeURIComponent(family)}/generations/${encodeURIComponent(gen)}/release`,
      { body },
    );
    return value(reply, asTyped<LeaseOut>);
  }

  /** GET /v1/zoo/release-index */
  async releaseIndex(opts?: ReleaseIndexOpts): Promise<ReleaseIndexOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/release-index', {
      query: {
        ...scopeQuery(opts),
        species: opts?.species,
        family: opts?.family,
        status: opts?.status,
        confirmed: opts?.confirmed,
      },
    });
    return value(reply, asTyped<ReleaseIndexOut>);
  }

  /** POST /v1/zoo/families/:family/generations/:gen/audits */
  async recordAudit(
    family: string,
    gen: string,
    body: RecordAuditBody,
  ): Promise<WeightAuditOut> {
    const reply = await this.transport.call(
      'POST',
      `/v1/zoo/families/${encodeURIComponent(family)}/generations/${encodeURIComponent(gen)}/audits`,
      { body },
    );
    return value(reply, asTyped<WeightAuditOut>);
  }

  /** POST /v1/zoo/families/:family/generations/:gen/confirm */
  async confirmAudit(
    family: string,
    gen: string,
    body: ConfirmAuditBody,
  ): Promise<WeightAuditOut> {
    const reply = await this.transport.call(
      'POST',
      `/v1/zoo/families/${encodeURIComponent(family)}/generations/${encodeURIComponent(gen)}/confirm`,
      { body },
    );
    return value(reply, asTyped<WeightAuditOut>);
  }

  /** GET /v1/zoo/updates */
  async updates(opts?: UpdatesOpts): Promise<UpdatesOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/updates', {
      query: {
        ...scopeQuery(opts),
        species: opts?.species,
        family: opts?.family,
        generation: opts?.generation,
        kind: opts?.kind,
        limit: opts?.limit,
      },
    });
    return value(reply, asTyped<UpdatesOut>);
  }

  /** GET /v1/zoo/models */
  async models(opts?: ModelsOpts): Promise<ModelsOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/models', {
      query: {
        ...scopeQuery(opts),
        family: opts?.family,
        status: opts?.status,
        q: opts?.q,
      },
    });
    return value(reply, asTyped<ModelsOut>);
  }

  /** GET /v1/zoo/models/:id */
  async model(id: string, opts?: ScopeOpts): Promise<ModelDetailOut> {
    const reply = await this.transport.call('GET', `/v1/zoo/models/${encodeURIComponent(id)}`, {
      query: scopeQuery(opts),
    });
    return value(reply, asTyped<ModelDetailOut>);
  }

  /** GET /v1/zoo/runs */
  async runs(opts?: RunsOpts): Promise<RunsOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/runs', {
      query: {
        ...scopeQuery(opts),
        study: opts?.study,
        system: opts?.system,
        model: opts?.model ?? opts?.system,
        domain: opts?.domain,
        benchmark: opts?.benchmark,
        scientist: opts?.scientist,
        outcome: opts?.outcome,
        q: opts?.q,
        limit: opts?.limit,
        cursor: opts?.cursor,
      },
    });
    return value(reply, asTyped<RunsOut>);
  }

  /** GET /v1/zoo/datasets */
  async datasets(opts?: DatasetsOpts): Promise<DatasetsOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/datasets', {
      query: {
        ...scopeQuery(opts),
        domain: opts?.domain,
        q: opts?.q,
      },
    });
    return value(reply, asTyped<DatasetsOut>);
  }

  /** GET /v1/zoo/commons */
  async commons(opts?: CommonsOpts): Promise<CommonsOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/commons', {
      query: {
        ...scopeQuery(opts),
        kind: opts?.kind,
        scope: opts?.scope,
        compatible_model: opts?.compatibleModel,
        q: opts?.q,
      },
    });
    return value(reply, asTyped<CommonsOut>);
  }

  /** GET /v1/zoo/commons/:id */
  async commonsArtifact(id: string, opts?: ScopeOpts): Promise<CommonsArtifact> {
    const reply = await this.transport.call('GET', `/v1/zoo/commons/${encodeURIComponent(id)}`, {
      query: scopeQuery(opts),
    });
    return value(reply, asTyped<CommonsArtifact>);
  }

  /** GET /v1/zoo/memory-banks */
  async memoryBanks(opts?: MemoryBanksOpts): Promise<MemoryBanksOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/memory-banks', {
      query: {
        ...scopeQuery(opts),
        kind: opts?.kind,
        scope: opts?.scope,
        compatible_model: opts?.compatibleModel,
        q: opts?.q,
      },
    });
    return value(reply, asTyped<MemoryBanksOut>);
  }

  /** GET /v1/zoo/memory-banks/:id */
  async memoryBank(id: string, opts?: ScopeOpts): Promise<MemoryBank> {
    const reply = await this.transport.call(
      'GET',
      `/v1/zoo/memory-banks/${encodeURIComponent(id)}`,
      { query: scopeQuery(opts) },
    );
    return value(reply, asTyped<MemoryBank>);
  }

  /** GET /v1/zoo/federated */
  async federated(opts?: ScopeOpts): Promise<FederatedOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/federated', {
      query: scopeQuery(opts),
    });
    return value(reply, asTyped<FederatedOut>);
  }

  /** GET /v1/zoo/chain */
  async chain(): Promise<ChainOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/chain');
    return value(reply, asTyped<ChainOut>);
  }

  /** GET /v1/zoo/health */
  async health(): Promise<HealthOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/health');
    return value(reply, asTyped<HealthOut>);
  }

  /**
   * Event-driven SSE stream reading `GET /v1/zoo/stream` (zero polling).
   * Yields `snapshot`, `generation_updated`, `status_update`, `lease_claimed`,
   * `lease_renewed`, `lease_released`, `audit_updated`, and `audit_confirmed`
   * frames as they arrive.
   */
  async *stream(opts?: StreamOpts): AsyncGenerator<ZooStreamEvent, void, unknown> {
    const res = await this.transport.stream(
      '/v1/zoo/stream',
      {
        ...scopeQuery(opts),
        species: opts?.species,
        family: opts?.family,
      },
      opts?.signal,
    );
    if (!res.ok) {
      const request = res.headers.get('x-request-id') ?? '';
      let detail = `HTTP ${res.status}`;
      let code = '';
      try {
        const text = await res.text();
        if (text) {
          try {
            const parsed = JSON.parse(text) as { code?: string; error?: string; detail?: string; message?: string };
            code = parsed.code ?? parsed.error ?? '';
            detail = parsed.detail ?? parsed.message ?? text;
          } catch {
            detail = text;
          }
        }
      } catch {
        // Keep HTTP status fallback.
      }
      throw new Fault(res.status, code, detail, request);
    }
    yield* parseSSEStream(res);
  }

  /** Canonical browser URL for the Global AI Zoo Dashboard. */
  dashboardUrl(): string {
    return `${this.transport.base}/v1/zoo/dashboard`;
  }
}
