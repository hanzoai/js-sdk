import { Fault } from './answer';
import type { ZooTransport } from './zoo';
import type { SubscribeReplayOpts, ZooRealtimeConfig, ZooReplayOut, ZooZapEvent } from './zoo-types';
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

function makeAbortError(): Error {
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

// Cloud qualifies the subject on subscription and sends its canonical topic.
function matchesTopic(got: string, want: string): boolean {
  return got === want || ((got === 'zoo.public' || got === 'zoo.private') && want.endsWith('-' + got));
}

function matchesEventFilter(ev: ZooZapEvent, species?: string, family?: string): boolean {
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

export class NativeZoo {
  constructor(protected readonly transport: ZooTransport) {}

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
      if (opts?.includePrivate && !cap?.length) {
        throw new Fault(401, 'unauthenticated', 'Private Zoo events require IAM authorization', '');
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
          redirect: 'error',
          cache: 'no-store',
          credentials: 'omit',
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

    let ackSubId: number | undefined;
    let latestSeq = 0;
    const events: ZooZapEvent<T>[] = [];
    for (const frame of frames) {
      if (frame.status < 200 || frame.status >= 300) {
        throw faultFromZapError(frame.status, frame.body, reqId);
      }
      if (isZapEventPush(frame.body)) {
        const push = decodeZapEventPush(frame.body);
        if (!matchesTopic(push.topic, topic) || push.subId !== subId) throw new Error('Zoo subscription mismatch');
        const ev = decodeZooStreamEvent<T>(push);
        if (matchesEventFilter(ev, opts?.species, opts?.family)) {
          events.push(ev);
        }
        if (push.seq > latestSeq) latestSeq = push.seq;
      } else if (frame.promiseId === promiseId && frame.body.byteLength >= 13) {
        const ack = decodeZapSubscribeAck(frame.body);
        if (ack.subId !== subId || ackSubId !== undefined) throw new Error('Invalid Zoo acknowledgement');
        ackSubId = ack.subId;
        latestSeq = Math.max(latestSeq, ack.latestSeq);
      }
    }
    if (ackSubId === undefined) throw new Error('Missing Zoo acknowledgement');
    return { subId: ackSubId, latestSeq, topic, events };
  }

  /**
   * Opens a live binary WebSocket ZAP v2 stream to `/v1/ws` (zero polling).
   * Sends `0x0010` Subscribe for `t-<org>-zoo.public` (or `t-<org>-zoo.private`
   * when `includePrivate: true`), yields typed `ZooZapEvent`s on `0x0013`
   * EventPush frames, and sends `0x0012` Ack for each delivered sequence.
   */
  async *streamZap<T = unknown>(opts?: SubscribeReplayOpts): AsyncGenerator<ZooZapEvent<T>, void, unknown> {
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
      queue: ZooZapEvent<T>[];
      waiters: Array<{
        resolve: (item: IteratorResult<ZooZapEvent<T>>) => void;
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
      if (opts?.includePrivate && !cap?.length) {
        throw new Fault(401, 'unauthenticated', 'Private Zoo events require IAM authorization', '');
      }

      const ws = new WS(cfg.wsEndpoint);
      ws.binaryType = 'arraybuffer';

      const queue: ZooZapEvent<T>[] = [];
      const waiters: Array<{
        resolve: (item: IteratorResult<ZooZapEvent<T>>) => void;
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
          else w.resolve({ value: undefined as unknown as ZooZapEvent<T>, done: true });
        }
      };

      const pushEvent = (ev: ZooZapEvent<T>): void => {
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
          const resp = parseZapResponse(raw);
          if (isZapEventPush(resp.body)) {
            const push = decodeZapEventPush(resp.body);
            if (resp.status < 200 || resp.status >= 300) throw faultFromZapError(resp.status, resp.body);
            if (!matchesTopic(push.topic, topic) || push.subId !== subId) throw new Error('Zoo subscription mismatch');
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
              if (decodeZapSubscribeAck(resp.body).subId !== subId) throw new Error('Invalid Zoo acknowledgement');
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
        })().catch((err: Error) => {
          finish(err);
          ws.close(4002, 'invalid_frame');
        });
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
        const next = await new Promise<IteratorResult<ZooZapEvent<T>>>((resolve, reject) => {
          session.waiters.push({ resolve, reject });
        });
        if (next.done) return;
        yield next.value;
      }
    } finally {
      session.cleanup();
    }
  }
}
