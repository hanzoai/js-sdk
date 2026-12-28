// zoo — typed client for the /v1/zoo/* Global AI Zoo API.
//
// Covers all 10 canonical AI species (zen 1–8, kai, enso, sekai, jin, satori,
// zoo, search, guard, agents), durable generation management mutations,
// unified binary ZAP v2 realtime (/v1/zap + /v1/ws, zero polling), and the
// dashboard URL.

import { Fault, value, type Call, type Query } from './answer';
import {
  ZOO_ZAP_CONTENT_TYPE,
  ZOO_ZAP_ENDPOINT,
  ZOO_ZAP_METHOD_ACK,
  ZOO_ZAP_METHOD_SUBSCRIBE,
  buildZapRequest,
  decodeUtf8,
  decodeZapEventPush,
  decodeZapSubscribeAck,
  decodeZooStreamEvent,
  encodeUtf8,
  encodeZapAck,
  encodeZapSubscribe,
  isZapEventPush,
  parseZapFrames,
  parseZapResponse,
  stripBearerPrefix,
  toUint8Array,
  zooRealtimeConfig,
  zooSubject,
  type ZooWebSocketCtor,
  type ZooWebSocketLike,
} from './zoo-zap';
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
  SubscribeReplayOpts,
  UpdateGenerationBody,
  UpdatesOpts,
  UpdatesOut,
  WeightAuditOut,
  ZooRealtimeConfig,
  ZooReplayOut,
  ZooStreamEvent,
} from './zoo-types';

export * from './zoo-types';
export * from './zoo-zap';

// ── Transport contract & ZAP helpers ─────────────────────────────────────────

export interface ZooTransport {
  readonly base: string;
  readonly call: Call;
  readonly token?: (refresh?: boolean) => Promise<string | undefined>;
  readonly WebSocket?: ZooWebSocketCtor;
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

function makeAbortError(): Error {
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

function matchesEventFilter(ev: ZooStreamEvent, species?: string, family?: string): boolean {
  if (species && ev.species && ev.species.toLowerCase() !== species.toLowerCase()) {
    return false;
  }
  if (family && ev.family && ev.family.toLowerCase() !== family.toLowerCase()) {
    return false;
  }
  return true;
}

function faultFromZapError(status: number, body: Uint8Array, request = ''): Fault {
  const text = decodeUtf8(body).trim();
  let code = '';
  let detail = text || `HTTP ${status}`;
  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text) as { code?: string; error?: string; detail?: string; message?: string };
      code = parsed.code ?? parsed.error ?? '';
      detail = parsed.detail ?? parsed.message ?? detail;
    } catch {
      // Keep plain text detail.
    }
  }
  return new Fault(status, code, detail, request);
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
   * Returns canonical ZAP v2 realtime endpoints and public/private subjects
   * for the configured API base and target organization.
   */
  realtimeConfig(org?: string): ZooRealtimeConfig {
    return zooRealtimeConfig(this.transport.base, org);
  }

  /**
   * Replays missed Zoo events from `cursor` over binary `POST /v1/zap`
   * (`Content-Type: application/x-zap`) using ZAP v2 opcode `0x0010` Subscribe.
   */
  async subscribeReplay<T = unknown>(opts?: SubscribeReplayOpts): Promise<ZooReplayOut<T>> {
    const topic = zooSubject(opts?.org, opts?.includePrivate);
    const subId = 1;
    const promiseId = 1;
    const cursor = opts?.cursor ?? 0;
    const url = `${this.transport.base}${ZOO_ZAP_ENDPOINT}`;

    const attempt = async (refresh: boolean): Promise<{ res: Response; raw: Uint8Array }> => {
      let cap: Uint8Array | undefined;
      if (opts?.includePrivate && this.transport.token) {
        const tok = await this.transport.token(refresh);
        if (tok) cap = encodeUtf8(stripBearerPrefix(tok));
      }
      const reqFrame = buildZapRequest({
        method: ZOO_ZAP_METHOD_SUBSCRIBE,
        promiseId,
        cap,
        payload: encodeZapSubscribe(subId, cursor, topic),
      });
      let res: Response;
      try {
        res = await globalThis.fetch(url, {
          method: 'POST',
          headers: {
            'content-type': ZOO_ZAP_CONTENT_TYPE,
            accept: ZOO_ZAP_CONTENT_TYPE,
          },
          body: reqFrame,
          ...(opts?.signal ? { signal: opts.signal } : {}),
        });
      } catch (cause) {
        if ((cause as Error)?.name === 'AbortError') throw cause;
        throw new Fault(0, 'unreachable', `POST ${url}: ${(cause as Error).message}`, '');
      }
      const raw = new Uint8Array(await res.arrayBuffer());
      return { res, raw };
    };

    let { res, raw } = await attempt(false);
    const reqId = res.headers.get('x-request-id') ?? '';
    if (res.status === 401 && opts?.includePrivate && this.transport.token) {
      ({ res, raw } = await attempt(true));
    }
    if (!res.ok) {
      throw faultFromZapError(res.status, raw, reqId);
    }

    let frames = parseZapFrames(raw);
    if (
      frames.length === 1 &&
      frames[0].status === 401 &&
      opts?.includePrivate &&
      this.transport.token
    ) {
      ({ res, raw } = await attempt(true));
      if (!res.ok) throw faultFromZapError(res.status, raw, res.headers.get('x-request-id') ?? '');
      frames = parseZapFrames(raw);
    }

    let ackSubId = subId;
    let latestSeq = 0;
    const events: ZooStreamEvent<T>[] = [];
    for (const frame of frames) {
      if (frame.status < 200 || frame.status >= 300) {
        throw faultFromZapError(frame.status, frame.body, reqId);
      }
      if (isZapEventPush(frame.body)) {
        const push = decodeZapEventPush(frame.body);
        const ev = decodeZooStreamEvent<T>(push);
        if (matchesEventFilter(ev, opts?.species, opts?.family)) {
          events.push(ev);
        }
        if (push.seq > latestSeq) latestSeq = push.seq;
      } else if (frame.promiseId === promiseId && frame.body.byteLength >= 13) {
        const ack = decodeZapSubscribeAck(frame.body);
        ackSubId = ack.subId;
        latestSeq = ack.latestSeq;
      }
    }
    return { subId: ackSubId, latestSeq, topic, events };
  }

  /**
   * Opens a live binary WebSocket ZAP v2 stream to `/v1/ws` (zero polling).
   * Sends `0x0010` Subscribe for `t-<org>-zoo.public` (or `t-<org>-zoo.private`
   * when `includePrivate: true`), yields typed `ZooStreamEvent`s on `0x0013`
   * EventPush frames, and sends `0x0012` Ack for each delivered sequence.
   */
  async *stream<T = unknown>(opts?: StreamOpts): AsyncGenerator<ZooStreamEvent<T>, void, unknown> {
    const signal = opts?.signal;
    if (signal?.aborted) throw makeAbortError();

    const WS: ZooWebSocketCtor | undefined =
      this.transport.WebSocket ??
      (globalThis as unknown as { WebSocket?: ZooWebSocketCtor }).WebSocket;
    if (!WS) {
      throw new Fault(0, 'unsupported', 'WebSocket is not available in this runtime', '');
    }

    const cfg = this.realtimeConfig(opts?.org);
    const topic = opts?.includePrivate ? cfg.subjects.private : cfg.subjects.public;
    const subId = 1;
    const subPromiseId = 1;
    let nextPromiseId = 2;

    const openOnce = async (refresh: boolean): Promise<{
      ws: ZooWebSocketLike;
      queue: ZooStreamEvent<T>[];
      waiters: Array<{
        resolve: (item: IteratorResult<ZooStreamEvent<T>>) => void;
        reject: (err: Error) => void;
      }>;
      state: { done: boolean; err: Error | null };
      cleanup: () => void;
    }> => {
      let cap: Uint8Array | undefined;
      if (opts?.includePrivate && this.transport.token) {
        const tok = await this.transport.token(refresh);
        if (tok) cap = encodeUtf8(stripBearerPrefix(tok));
      }

      const ws = new WS(cfg.wsEndpoint);
      ws.binaryType = 'arraybuffer';

      const queue: ZooStreamEvent<T>[] = [];
      const waiters: Array<{
        resolve: (item: IteratorResult<ZooStreamEvent<T>>) => void;
        reject: (err: Error) => void;
      }> = [];
      const state: { done: boolean; err: Error | null } = { done: false, err: null };

      let ackSettled = false;
      let resolveAck!: () => void;
      let rejectAck!: (err: Error) => void;
      const ackPromise = new Promise<void>((res, rej) => {
        resolveAck = res;
        rejectAck = rej;
      });

      const finish = (err: Error | null): void => {
        if (state.done) return;
        state.done = true;
        state.err = err;
        if (!ackSettled) {
          ackSettled = true;
          rejectAck(err ?? new Fault(0, 'closed', 'ZAP WebSocket closed before subscribe ack', ''));
        }
        while (waiters.length > 0) {
          const w = waiters.shift()!;
          if (err) w.reject(err);
          else w.resolve({ value: undefined as unknown as ZooStreamEvent<T>, done: true });
        }
      };

      const pushEvent = (ev: ZooStreamEvent<T>): void => {
        if (state.done) return;
        const w = waiters.shift();
        if (w) w.resolve({ value: ev, done: false });
        else queue.push(ev);
      };

      const onAbort = (): void => {
        try {
          ws.close(1000, 'aborted');
        } catch {
          // Ignore close races on abort.
        }
        finish(makeAbortError());
      };
      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }
      const cleanup = (): void => {
        if (signal) signal.removeEventListener('abort', onAbort);
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        try {
          if (ws.readyState === 0 || ws.readyState === 1) ws.close(1000, 'done');
        } catch {
          // Ignore close errors.
        }
      };

      ws.onopen = () => {
        if (state.done) return;
        try {
          const subReq = buildZapRequest({
            method: ZOO_ZAP_METHOD_SUBSCRIBE,
            promiseId: subPromiseId,
            cap,
            payload: encodeZapSubscribe(subId, opts?.cursor ?? 0, topic),
          });
          ws.send(subReq);
        } catch (err) {
          finish(err instanceof Error ? err : new Fault(0, 'ws_send', String(err), ''));
        }
      };

      ws.onmessage = (msg) => {
        void (async () => {
          const raw = await toUint8Array(msg.data);
          if (!raw || raw.byteLength === 0) return;
          let resp;
          try {
            resp = parseZapResponse(raw);
          } catch {
            return;
          }
          if (isZapEventPush(resp.body)) {
            const push = decodeZapEventPush(resp.body);
            try {
              const ackFrame = buildZapRequest({
                method: ZOO_ZAP_METHOD_ACK,
                promiseId: nextPromiseId++,
                payload: encodeZapAck(push.seq),
              });
              ws.send(ackFrame);
            } catch {
              // Ignore best-effort ack write error if closing.
            }
            const ev = decodeZooStreamEvent<T>(push);
            if (matchesEventFilter(ev, opts?.species, opts?.family)) {
              pushEvent(ev);
            }
            return;
          }
          if (!ackSettled && resp.promiseId === subPromiseId) {
            if (resp.status >= 200 && resp.status < 300) {
              ackSettled = true;
              resolveAck();
            } else {
              const fault = faultFromZapError(resp.status, resp.body);
              try {
                ws.close(1000, 'subscribe_rejected');
              } catch {
                // Ignore close error.
              }
              finish(fault);
            }
          }
        })();
      };

      ws.onerror = () => {
        if (!state.done) {
          finish(new Fault(0, 'unreachable', `WS ${cfg.wsEndpoint}: connection error`, ''));
        }
      };

      ws.onclose = () => {
        finish(null);
      };

      try {
        await ackPromise;
      } catch (err) {
        cleanup();
        throw err;
      }
      return { ws, queue, waiters, state, cleanup };
    };

    let session;
    try {
      session = await openOnce(false);
    } catch (err) {
      if (
        err instanceof Fault &&
        err.status === 401 &&
        opts?.includePrivate &&
        this.transport.token
      ) {
        session = await openOnce(true);
      } else {
        throw err;
      }
    }

    try {
      while (true) {
        if (signal?.aborted) throw makeAbortError();
        if (session.state.err) throw session.state.err;
        if (session.queue.length > 0) {
          yield session.queue.shift()!;
          continue;
        }
        if (session.state.done) {
          return;
        }
        const next = await new Promise<IteratorResult<ZooStreamEvent<T>>>((resolve, reject) => {
          session.waiters.push({ resolve, reject });
        });
        if (next.done) return;
        yield next.value;
      }
    } finally {
      session.cleanup();
    }
  }

  /** Canonical browser URL for the Global AI Zoo Dashboard. */
  dashboardUrl(): string {
    return `${this.transport.base}/v1/zoo/dashboard`;
  }
}
