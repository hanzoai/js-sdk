// Copyright © 2026 Hanzo AI. Apache-2.0 License.
//
// Hanzo Shared First-Party Binary ZAP Client (`/v1/zap`, HIP-1501 / HIP-0119 / HIP-0128 / HIP-1482).
//
// - Single canonical binary RPC endpoint: `/v1/zap` (zero gRPC, zero sidecars, Pure-PQ TLS)
// - Transport hierarchy:
//     1. QUIC WebTransport (`https://zap.hanzo.ai/v1/zap`) — primary full-duplex
//     2. Binary WebSocket (`wss://api.hanzo.ai/v1/ws`)     — universal duplex fallback
//     3. Binary HTTP/2 fetch (`POST https://api.hanzo.ai/v1/zap`, `application/x-zap`) — unary/stream RPC
// - External SSE compatibility endpoint: `/v1/sse`
// - ZERO JSON serialization on the ZAP wire (Uint8Array / DataView only).
// - Monotonic correlation promise IDs, explicit ACK resolution, durable
//   sequence-cursor subscriptions with automatic replay on reconnect, and
//   exponential backoff with jitter.

import {
  CONTENT_TYPE,
  GRAPHQL_PATH,
  MCP_PATH,
  Method,
  PATH,
  SSE_PATH,
  WIRE_VERSION,
  WS_PATH,
  decodeAuthAck,
  decodeEventPush,
  decodePingAck,
  decodeSubscribeAck,
  encodeAckReq,
  encodeGraphQLReq,
  encodeMCPReq,
  encodeSubscribeReq,
  encodeUnsubscribeReq,
  type AuthAck,
  type EventPush,
  type PingAck,
} from "./zap-codecs";

export * from "./zap-codecs";

const ZAP_HEADER_SIZE = 16;
const REQ_FIXED_SIZE = 28;
const RESP_FIXED_SIZE = 20;
const REQ_HEADER_SIZE = ZAP_HEADER_SIZE + REQ_FIXED_SIZE;   // 44
const RESP_HEADER_SIZE = ZAP_HEADER_SIZE + RESP_FIXED_SIZE; // 36
const ZAP_VERSION_2 = 2;
const MSG_TYPE_ROUTER_BASE = 200 << 8;

const textEnc = new TextEncoder();
const textDec = new TextDecoder();
const EMPTY = new Uint8Array(0);

/** 4-byte ASCII magic prefix for stateless cross-pod AES-256-GCM ZAP session tickets. */
export const TICKET_MAGIC = new Uint8Array([0x5a, 0x50, 0x54, 0x31]); // "ZPT1"
/** Minimum valid binary ticket size: 4B magic + 12B GCM nonce + 16B tag (+ encrypted payload). */
export const TICKET_MIN_BYTES = 32;
/** Default server-side ticket TTL (matches `zapmux.DefaultTicketTTL = 5 * time.Minute`). */
export const DEFAULT_TICKET_TTL_MS = 5 * 60 * 1000;
/** Proactive refresh margin before expiry (60s prior to 5m TTL). */
export const DEFAULT_TICKET_REFRESH_MARGIN_MS = 60 * 1000;

export interface TicketRequest {}

export interface SessionTicket {
  raw: Uint8Array;
  issuedAtMs: number;
  expiresAtMs: number;
}

export type TicketResponse = SessionTicket;

/** Returns true if `raw` is a well-formed `"ZPT1"` stateless binary session ticket. */
export function isSessionTicket(raw: Uint8Array): boolean {
  return (
    raw.byteLength >= TICKET_MIN_BYTES &&
    raw[0] === 0x5a &&
    raw[1] === 0x50 &&
    raw[2] === 0x54 &&
    raw[3] === 0x31
  );
}

/** Encodes a `Method.TICKET (0x0003)` request payload (empty per HIP-1501 / `zapmux.go`). */
export function encodeTicketReq(_req?: TicketRequest): Uint8Array {
  return EMPTY;
}

/** Validates and wraps a `"ZPT1"` binary response body from `Method.TICKET (0x0003)`. */
export function decodeTicketResp(
  raw: Uint8Array,
  ttlMs = DEFAULT_TICKET_TTL_MS,
  nowMs = Date.now(),
): SessionTicket {
  if (!isSessionTicket(raw)) {
    throw new Error("zap: invalid ZPT1 session ticket");
  }
  const copy = new Uint8Array(raw.byteLength);
  copy.set(raw);
  return {
    raw: copy,
    issuedAtMs: nowMs,
    expiresAtMs: nowMs + ttlMs,
  };
}

export interface ZapRpcCall {
  method: number;
  promiseId: number;
  target?: number;
  cap?: Uint8Array;
  payload?: Uint8Array;
}

export interface ZapRpcResponse {
  status: number;
  promiseId: number;
  body: Uint8Array;
}

/**
 * Encodes one ZAP v2 RPC request envelope into a single exact-sized Uint8Array
 * byte-identical to `zap-proto.io/go/rpc.BuildRequest` and Rust `zaphttp::router_request`.
 */
export function buildRequestEnvelope(call: ZapRpcCall): Uint8Array {
  const cap = call.cap ?? EMPTY;
  const payload = call.payload ?? EMPTY;
  const total = REQ_HEADER_SIZE + cap.byteLength + payload.byteLength;
  const buf = new Uint8Array(total);
  const dv = new DataView(buf.buffer);

  buf[0] = 0x5a;
  buf[1] = 0x41;
  buf[2] = 0x50;
  buf[3] = 0x00;
  dv.setUint16(4, ZAP_VERSION_2, true);
  dv.setUint16(6, MSG_TYPE_ROUTER_BASE, true);
  dv.setUint32(8, ZAP_HEADER_SIZE, true);
  dv.setUint32(12, total, true);

  dv.setUint32(16, call.method >>> 0, true);
  dv.setUint32(20, call.promiseId >>> 0, true);
  dv.setUint32(24, (call.target ?? 0) >>> 0, true);

  let dataPos = REQ_HEADER_SIZE;
  if (cap.byteLength > 0) {
    const fieldAbs = 16 + 12;
    dv.setUint32(fieldAbs, dataPos - fieldAbs, true);
    dv.setUint32(fieldAbs + 4, cap.byteLength, true);
    buf.set(cap, dataPos);
    dataPos += cap.byteLength;
  }
  if (payload.byteLength > 0) {
    const fieldAbs = 16 + 20;
    dv.setUint32(fieldAbs, dataPos - fieldAbs, true);
    dv.setUint32(fieldAbs + 4, payload.byteLength, true);
    buf.set(payload, dataPos);
  }
  return buf;
}

/**
 * Decodes a ZAP v2 RPC response envelope with zero copy (body is a subarray view).
 */
export function parseResponseEnvelope(raw: Uint8Array): ZapRpcResponse {
  if (raw.byteLength < RESP_HEADER_SIZE) {
    throw new RangeError("zap: truncated response envelope");
  }
  if (raw[0] !== 0x5a || raw[1] !== 0x41 || raw[2] !== 0x50 || raw[3] !== 0x00) {
    throw new Error("zap: invalid magic");
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const rootPos = dv.getUint32(8, true);
  if (rootPos + RESP_FIXED_SIZE > raw.byteLength) {
    throw new RangeError("zap: invalid response root offset");
  }
  const status = dv.getUint32(rootPos, true);
  const promiseId = dv.getUint32(rootPos + 4, true);
  const bodyFieldAbs = rootPos + 12;
  const relOff = dv.getUint32(bodyFieldAbs, true);
  const bodyLen = dv.getUint32(bodyFieldAbs + 4, true);
  if (bodyLen === 0) {
    return { status, promiseId, body: EMPTY };
  }
  const bodyStart = bodyFieldAbs + relOff;
  if (bodyStart + bodyLen > raw.byteLength) {
    throw new RangeError("zap: response body out of bounds");
  }
  return { status, promiseId, body: raw.subarray(bodyStart, bodyStart + bodyLen) };
}

export interface ZapWebSocketLike {
  binaryType: string;
  send(data: Uint8Array): void;
  close(): void;
  addEventListener(type: string, listener: (ev: any) => void): void;
}

export type ZapWebSocketCtor = new (url: string) => ZapWebSocketLike;

export type ZapFetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: Uint8Array },
) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>;

export interface ZapClientOptions {
  apiBase?: string;
  webTransportBase?: string;
  getToken: () => string | Promise<string>;
  preferWebTransport?: boolean;
  /** Enable automatic `"ZPT1"` stateless session ticket minting, caching & presentation (default: true). */
  useTickets?: boolean;
  /** Assumed TTL in ms for minted `"ZPT1"` tickets (default: 300_000 = 5 min). */
  ticketTtlMs?: number;
  /** Refresh cached tickets proactively when within this many ms of expiry (default: 60_000 = 1 min). */
  ticketRefreshMarginMs?: number;
  /** Optional clock supplier in epoch milliseconds (primarily for deterministic testing). */
  now?: () => number;
  WebSocketImpl?: ZapWebSocketCtor;
  fetchImpl?: ZapFetchLike;
}

interface PendingRpc {
  resolve: (resp: ZapRpcResponse) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface ActiveSub {
  subId: number;
  topic: string;
  cursorSeq: bigint;
  callback: (ev: EventPush) => void;
}

interface DuplexLink {
  send(frame: Uint8Array): Promise<void>;
  close(): void;
}

/**
 * Shared first-party Hanzo ZAP client (`HanzoZapClient`).
 * One authenticated multiplexed connection per identity/tenant shared across
 * every subsystem in Web, Desktop, or Node/CLI runtimes.
 */
export class HanzoZapClient {
  private readonly opts: ZapClientOptions;
  private readonly apiBase: string;
  private readonly useTickets: boolean;
  private readonly ticketTtlMs: number;
  private readonly ticketRefreshMarginMs: number;
  private readonly now: () => number;
  private nextPromise = 1;
  private nextSub = 1;
  private link: DuplexLink | null = null;
  private closed = false;
  private connecting: Promise<void> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private backoffMs = 500;
  private readonly pending = new Map<number, PendingRpc>();
  private readonly subs = new Map<number, ActiveSub>();
  private authInfo: AuthAck | null = null;
  private cachedTicket: SessionTicket | null = null;
  private ticketMinting: Promise<SessionTicket | null> | null = null;
  private ticketUnsupported = false;

  constructor(opts: ZapClientOptions) {
    this.opts = opts;
    this.apiBase = (opts.apiBase ?? "https://api.hanzo.ai").replace(/\/$/, "");
    this.useTickets = opts.useTickets ?? true;
    this.ticketTtlMs = opts.ticketTtlMs ?? DEFAULT_TICKET_TTL_MS;
    this.ticketRefreshMarginMs = opts.ticketRefreshMarginMs ?? DEFAULT_TICKET_REFRESH_MARGIN_MS;
    this.now = opts.now ?? Date.now;
  }

  get session(): AuthAck | null {
    return this.authInfo;
  }

  get connected(): boolean {
    return this.link !== null;
  }

  /** Returns the currently cached unexpired `"ZPT1"` session ticket, or `null`. */
  get ticket(): SessionTicket | null {
    if (!this.cachedTicket) return null;
    if (this.now() >= this.cachedTicket.expiresAtMs) {
      this.cachedTicket = null;
      return null;
    }
    return this.cachedTicket;
  }

  /** Invalidates any cached `"ZPT1"` session ticket (e.g. on logout or account switch). */
  clearTicket(): void {
    this.cachedTicket = null;
    this.ticketUnsupported = false;
  }

  /** Explicitly mints and caches a fresh `"ZPT1"` stateless session resumption ticket (`Method.TICKET = 0x0003`). */
  async mintTicket(timeoutMs = 10_000): Promise<SessionTicket> {
    if (this.link) {
      const promiseId = this.allocPromise();
      const env = buildRequestEnvelope({
        method: Method.TICKET,
        promiseId,
        payload: encodeTicketReq(),
      });
      const resp = await this.sendAndAwait(promiseId, env, timeoutMs);
      if (resp.status !== 200) {
        throw new Error(`zap ticket failed: ${resp.status}`);
      }
      const ticket = decodeTicketResp(resp.body, this.ticketTtlMs, this.now());
      this.cachedTicket = ticket;
      this.ticketUnsupported = false;
      return ticket;
    }
    const token = await this.opts.getToken();
    const resp = await this.sendHttpEnvelope(Method.TICKET, textEnc.encode(token), encodeTicketReq());
    if (resp.status !== 200) {
      throw new Error(`zap ticket failed: ${resp.status}`);
    }
    const ticket = decodeTicketResp(resp.body, this.ticketTtlMs, this.now());
    this.cachedTicket = ticket;
    this.ticketUnsupported = false;
    return ticket;
  }

  private allocPromise(): number {
    const p = this.nextPromise++;
    if (this.nextPromise > 0x7fffffff) this.nextPromise = 1;
    return p;
  }

  async connect(): Promise<AuthAck> {
    if (this.link && this.authInfo) return this.authInfo;
    if (!this.connecting) {
      this.connecting = this.establishDuplex().finally(() => {
        this.connecting = null;
      });
    }
    await this.connecting;
    if (!this.authInfo) throw new Error("zap: authentication did not complete");
    return this.authInfo;
  }

  /** Builds the external HTTP/2 SSE URL (`/v1/sse?topic=...`) for compatibility consumers. */
  sseUrl(topic = "*", cursorSeq?: bigint): string {
    const qs = cursorSeq && cursorSeq > BigInt(0)
      ? `topic=${encodeURIComponent(topic)}&cursor=${cursorSeq.toString()}`
      : `topic=${encodeURIComponent(topic)}`;
    return `${this.apiBase}${SSE_PATH}?${qs}`;
  }

  /** Canonical host-wide GraphQL endpoint (`/v1/graphql`) projected from the same ZAP surface. */
  graphqlUrl(): string {
    return `${this.apiBase}${GRAPHQL_PATH}`;
  }

  /** Canonical host-wide MCP endpoint (`/v1/mcp`) projected from the same ZAP surface. */
  mcpUrl(): string {
    return `${this.apiBase}${MCP_PATH}`;
  }

  /** Executes a GraphQL query/mutation over the shared binary ZAP session (`Method.GRAPHQL = 0x0020`). */
  async graphql(
    query: string,
    variables: Uint8Array = EMPTY,
    operationName = "",
  ): Promise<ZapRpcResponse> {
    return this.call(
      Method.GRAPHQL,
      encodeGraphQLReq({ version: WIRE_VERSION, query, operationName, variables }),
    );
  }

  /** Executes an MCP RPC (`initialize`, `tools/list`, `tools/call`) over the shared binary ZAP session (`Method.MCP = 0x0021`). */
  async mcp(method: string, params: Uint8Array = EMPTY): Promise<ZapRpcResponse> {
    return this.call(
      Method.MCP,
      encodeMCPReq({ version: WIRE_VERSION, method, params }),
    );
  }

  async callHttp(method: number, payload: Uint8Array = EMPTY): Promise<ZapRpcResponse> {
    if (method === Method.TICKET) {
      const token = await this.opts.getToken();
      const resp = await this.sendHttpEnvelope(method, textEnc.encode(token), payload);
      if (resp.status === 200 && isSessionTicket(resp.body)) {
        this.cachedTicket = decodeTicketResp(resp.body, this.ticketTtlMs, this.now());
        this.ticketUnsupported = false;
      }
      return resp;
    }

    if (this.useTickets && !this.ticketUnsupported && this.ticketNeedsRefresh()) {
      await this.refreshTicketBestEffort();
    }

    const ticket = this.activeTicketBytes();
    const cap = ticket ?? textEnc.encode(await this.opts.getToken());
    const resp = await this.sendHttpEnvelope(method, cap, payload);
    if (ticket && resp.status === 401) {
      this.cachedTicket = null;
      const bearer = textEnc.encode(await this.opts.getToken());
      const retry = await this.sendHttpEnvelope(method, bearer, payload);
      if (retry.status === 200 && this.useTickets && !this.ticketUnsupported) {
        void this.refreshTicketBestEffort();
      }
      return retry;
    }
    return resp;
  }

  async call(method: number, payload: Uint8Array = EMPTY, timeoutMs = 15_000): Promise<ZapRpcResponse> {
    if (!this.link) {
      await this.connect();
    }
    if (
      this.useTickets &&
      !this.ticketUnsupported &&
      method !== Method.TICKET &&
      this.ticketNeedsRefresh() &&
      !this.ticketMinting
    ) {
      void this.refreshTicketBestEffort();
    }
    const promiseId = this.allocPromise();
    const env = buildRequestEnvelope({ method, promiseId, payload });
    return this.sendAndAwait(promiseId, env, timeoutMs);
  }

  async ping(): Promise<PingAck> {
    const resp = await this.call(Method.PING);
    if (resp.status !== 200) {
      throw new Error(`zap ping failed: ${resp.status}`);
    }
    return decodePingAck(resp.body);
  }

  async ack(seq: bigint): Promise<void> {
    const resp = await this.call(Method.ACK, encodeAckReq({ version: WIRE_VERSION, seq }));
    if (resp.status !== 200) {
      throw new Error(`zap ack failed: ${resp.status}`);
    }
  }

  async on(
    topic: string,
    callback: (ev: EventPush) => void,
    cursorSeq = BigInt(0),
  ): Promise<() => Promise<void>> {
    await this.connect();
    const subId = this.nextSub++;
    const sub: ActiveSub = { subId, topic, cursorSeq, callback };
    this.subs.set(subId, sub);

    const resp = await this.call(
      Method.SUBSCRIBE,
      encodeSubscribeReq({ version: WIRE_VERSION, subId, cursorSeq, topic }),
    );
    if (resp.status !== 200) {
      this.subs.delete(subId);
      throw new Error(`zap subscribe(${topic}) failed: ${resp.status}`);
    }
    const ack = decodeSubscribeAck(resp.body);
    if (cursorSeq === BigInt(0) && ack.latestSeq > sub.cursorSeq) {
      sub.cursorSeq = ack.latestSeq;
    }

    return async () => {
      this.subs.delete(subId);
      if (this.link) {
        await this.call(
          Method.UNSUBSCRIBE,
          encodeUnsubscribeReq({ version: WIRE_VERSION, subId }),
        ).catch(() => {});
      }
    };
  }

  close(): void {
    this.closed = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.link?.close();
    this.link = null;
    this.failAllPending(new Error("zap client closed"));
  }

  private activeTicketBytes(): Uint8Array | null {
    if (!this.useTickets) return null;
    const t = this.ticket;
    return t ? t.raw : null;
  }

  private ticketNeedsRefresh(): boolean {
    const t = this.ticket;
    if (!t) return true;
    return this.now() >= t.expiresAtMs - this.ticketRefreshMarginMs;
  }

  private async sendHttpEnvelope(
    method: number,
    cap: Uint8Array,
    payload: Uint8Array,
  ): Promise<ZapRpcResponse> {
    const promiseId = this.allocPromise();
    const env = buildRequestEnvelope({ method, promiseId, cap, payload });
    const fetchFn: ZapFetchLike =
      this.opts.fetchImpl ?? ((globalThis as unknown as { fetch: ZapFetchLike }).fetch);
    const res = await fetchFn(`${this.apiBase}${PATH}`, {
      method: "POST",
      headers: { "Content-Type": CONTENT_TYPE },
      body: env,
    });
    if (!res.ok) {
      throw new Error(`zap http ${res.status}`);
    }
    const raw = new Uint8Array(await res.arrayBuffer());
    return parseResponseEnvelope(raw);
  }

  private refreshTicketBestEffort(): Promise<SessionTicket | null> {
    if (!this.useTickets || this.ticketUnsupported) {
      return Promise.resolve(null);
    }
    if (this.ticketMinting) {
      return this.ticketMinting;
    }
    const task = (async (): Promise<SessionTicket | null> => {
      try {
        let resp: ZapRpcResponse;
        if (this.link) {
          const promiseId = this.allocPromise();
          const env = buildRequestEnvelope({
            method: Method.TICKET,
            promiseId,
            payload: encodeTicketReq(),
          });
          resp = await this.sendAndAwait(promiseId, env, 5_000);
        } else {
          const token = await this.opts.getToken();
          resp = await this.sendHttpEnvelope(Method.TICKET, textEnc.encode(token), encodeTicketReq());
        }
        if (resp.status === 200 && isSessionTicket(resp.body)) {
          const ticket = decodeTicketResp(resp.body, this.ticketTtlMs, this.now());
          this.cachedTicket = ticket;
          return ticket;
        }
        if (resp.status === 404 || resp.status === 405 || resp.status === 501) {
          this.ticketUnsupported = true;
        }
        return null;
      } catch {
        return null;
      }
    })().finally(() => {
      this.ticketMinting = null;
    });
    this.ticketMinting = task;
    return task;
  }

  private async openDuplexLink(): Promise<DuplexLink> {
    const preferWT = this.opts.preferWebTransport ?? true;
    if (preferWT && typeof (globalThis as Record<string, unknown>).WebTransport === "function") {
      const wtBase = (this.opts.webTransportBase ?? this.apiBase).replace(/\/$/, "");
      try {
        return await this.openWebTransport(`${wtBase}${PATH}`);
      } catch {
        // fall back to binary WebSocket
      }
    }
    const wsBase = this.apiBase
      .replace(/^https:\/\//, "wss://")
      .replace(/^http:\/\//, "ws://");
    return this.openWebSocket(`${wsBase}${WS_PATH}`);
  }

  private async establishDuplex(): Promise<void> {
    let ticket = this.activeTicketBytes();
    let link = await this.openDuplexLink();
    this.link = link;
    this.backoffMs = 500;

    let cap = ticket ?? textEnc.encode(await this.opts.getToken());
    let authResp: ZapRpcResponse;
    try {
      const authPromise = this.allocPromise();
      const authEnv = buildRequestEnvelope({
        method: Method.AUTH,
        promiseId: authPromise,
        cap,
      });
      authResp = await this.sendAndAwait(authPromise, authEnv, 10_000);
    } catch (err) {
      if (!ticket) {
        link.close();
        this.link = null;
        throw err;
      }
      // Server may have closed the socket immediately after rejecting an expired/rotated ticket.
      this.cachedTicket = null;
      ticket = null;
      link.close();
      this.link = null;
      link = await this.openDuplexLink();
      this.link = link;
      cap = textEnc.encode(await this.opts.getToken());
      const retryPromise = this.allocPromise();
      const retryEnv = buildRequestEnvelope({
        method: Method.AUTH,
        promiseId: retryPromise,
        cap,
      });
      authResp = await this.sendAndAwait(retryPromise, retryEnv, 10_000);
    }

    if (authResp.status === 401 && ticket) {
      // Stale/rotated ZPT1 ticket rejected: clear cache, open fresh link, and fall back to IAM bearer.
      this.cachedTicket = null;
      link.close();
      this.link = null;
      link = await this.openDuplexLink();
      this.link = link;
      const retryPromise = this.allocPromise();
      const retryEnv = buildRequestEnvelope({
        method: Method.AUTH,
        promiseId: retryPromise,
        cap: textEnc.encode(await this.opts.getToken()),
      });
      authResp = await this.sendAndAwait(retryPromise, retryEnv, 10_000);
    }

    if (authResp.status !== 200) {
      link.close();
      this.link = null;
      throw new Error(`zap auth rejected (${authResp.status}): ${textDec.decode(authResp.body)}`);
    }
    this.authInfo = decodeAuthAck(authResp.body);

    // Automatically mint/refresh a stateless "ZPT1" ticket on the authenticated session
    // so subsequent POST /v1/zap calls and WS/WT reconnects skip IAM validation (~400 ns).
    if (this.useTickets && !this.ticketUnsupported && this.ticketNeedsRefresh()) {
      await this.refreshTicketBestEffort();
    }

    for (const sub of this.subs.values()) {
      const p = this.allocPromise();
      const subEnv = buildRequestEnvelope({
        method: Method.SUBSCRIBE,
        promiseId: p,
        payload: encodeSubscribeReq({
          version: WIRE_VERSION,
          subId: sub.subId,
          cursorSeq: sub.cursorSeq,
          topic: sub.topic,
        }),
      });
      await this.sendAndAwait(p, subEnv, 10_000).catch(() => {});
    }
  }

  private async openWebTransport(url: string): Promise<DuplexLink> {
    const WT = (globalThis as unknown as { WebTransport: new (u: string) => any }).WebTransport;
    const wt = new WT(url);
    await wt.ready;
    const stream = await wt.createBidirectionalStream();
    const writer = stream.writable.getWriter();
    const reader = stream.readable.getReader();

    const link: DuplexLink = {
      async send(frame: Uint8Array) {
        const out = new Uint8Array(4 + frame.byteLength);
        new DataView(out.buffer).setUint32(0, frame.byteLength, true);
        out.set(frame, 4);
        await writer.write(out);
      },
      close() {
        try {
          wt.close();
        } catch {}
      },
    };

    (async () => {
      let acc = new Uint8Array(0);
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (!value || value.byteLength === 0) continue;
          const merged = new Uint8Array(acc.byteLength + value.byteLength);
          merged.set(acc, 0);
          merged.set(value, acc.byteLength);
          acc = merged;
          while (acc.byteLength >= 4) {
            const len = new DataView(acc.buffer, acc.byteOffset, 4).getUint32(0, true);
            if (acc.byteLength < 4 + len) break;
            const frame = acc.subarray(4, 4 + len);
            acc = acc.subarray(4 + len);
            this.handleIncoming(frame);
          }
        }
      } catch {
        // stream dropped -> reconnect
      } finally {
        this.onDisconnect(link);
      }
    })();

    return link;
  }

  private openWebSocket(url: string): Promise<DuplexLink> {
    const WS: ZapWebSocketCtor =
      this.opts.WebSocketImpl ??
      ((globalThis as unknown as { WebSocket: ZapWebSocketCtor }).WebSocket);
    return new Promise((resolve, reject) => {
      const ws = new WS(url);
      ws.binaryType = "arraybuffer";
      let opened = false;
      const link: DuplexLink = {
        async send(frame: Uint8Array) {
          ws.send(frame);
        },
        close() {
          try {
            ws.close();
          } catch {}
        },
      };

      ws.addEventListener("open", () => {
        opened = true;
        resolve(link);
      });

      ws.addEventListener("message", (ev: { data: unknown }) => {
        if (ev.data instanceof ArrayBuffer) {
          this.handleIncoming(new Uint8Array(ev.data));
        } else if (ev.data instanceof Uint8Array) {
          this.handleIncoming(ev.data);
        }
      });

      ws.addEventListener("error", () => {
        if (!opened) reject(new Error(`zap ws connect failed: ${url}`));
      });

      ws.addEventListener("close", () => {
        if (opened) this.onDisconnect(link);
      });
    });
  }

  private sendAndAwait(promiseId: number, frame: Uint8Array, timeoutMs: number): Promise<ZapRpcResponse> {
    const link = this.link;
    if (!link) return Promise.reject(new Error("zap: not connected"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(promiseId);
        reject(new Error(`zap rpc timeout (promise=${promiseId})`));
      }, timeoutMs);
      this.pending.set(promiseId, { resolve, reject, timer });
      link.send(frame).catch((err) => {
        clearTimeout(timer);
        this.pending.delete(promiseId);
        reject(err instanceof Error ? err : new Error(String(err)));
      });
    });
  }

  private handleIncoming(raw: Uint8Array): void {
    let resp: ZapRpcResponse;
    try {
      resp = parseResponseEnvelope(raw);
    } catch {
      return;
    }

    const waiter = this.pending.get(resp.promiseId);
    if (waiter) {
      clearTimeout(waiter.timer);
      this.pending.delete(resp.promiseId);
      waiter.resolve(resp);
      return;
    }

    if (resp.status === 200 && resp.body.byteLength >= 5) {
      const op = new DataView(resp.body.buffer, resp.body.byteOffset, 4).getUint32(0, true);
      if (op === Method.EVENT_PUSH) {
        try {
          const ev = decodeEventPush(resp.body);
          const sub = this.subs.get(ev.subId);
          if (sub) {
            if (ev.seq > sub.cursorSeq) sub.cursorSeq = ev.seq;
            sub.callback(ev);
          }
        } catch {
          // ignore malformed frame
        }
      }
    }
  }

  private onDisconnect(closedLink?: DuplexLink): void {
    if (closedLink && this.link !== closedLink) return;
    this.link = null;
    this.failAllPending(new Error("zap connection closed"));
    if (this.closed || this.subs.size === 0) return;
    if (this.reconnectTimer !== null) return;
    const jitter = Math.floor(Math.random() * Math.max(1, this.backoffMs / 4));
    const delay = this.backoffMs + jitter;
    this.backoffMs = Math.min(this.backoffMs * 2, 30_000);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect().catch(() => this.onDisconnect());
    }, delay);
  }

  private failAllPending(err: Error): void {
    for (const [id, p] of this.pending.entries()) {
      clearTimeout(p.timer);
      this.pending.delete(id);
      p.reject(err);
    }
  }
}
