// zoo-zap — zero-dependency ZAP v2 binary wire codec for /v1/zap and /v1/ws.
//
// Byte-identical to hanzoai/cloud sdk/zapmux + zap-proto.io/go/rpc:
//   - Request envelope (44B header + cap + payload, little-endian)
//   - Response envelope (36B header + body, little-endian)
//   - Opcodes (WireVersion = 1):
//       0x0010 Subscribe   [u8 1][u32 sub_id][u64 cursor_seq][u16 topic_len][topic]
//       0x0012 Ack         [u8 1][u64 seq]
//       0x0013 EventPush   [u32 0x0013][u8 1][u64 seq][u32 sub_id][u16 topic_len][topic][u32 payload_len][payload]

import type {
  ZooRealtimeConfig,
  ZooRealtimeSubjects,
  ZooStreamEvent,
} from './zoo-types';

export const ZOO_ZAP_PROTOCOL = 'zap' as const;
export const ZOO_ZAP_ENDPOINT = '/v1/zap' as const;
export const ZOO_ZAP_WS_ENDPOINT = '/v1/ws' as const;
export const ZOO_ZAP_CONTENT_TYPE = 'application/x-zap' as const;
export const ZOO_ZAP_DEFAULT_ORG = 'hanzo' as const;

export const ZOO_ZAP_WIRE_VERSION = 1;
export const ZOO_ZAP_METHOD_SUBSCRIBE = 0x0010;
export const ZOO_ZAP_METHOD_UNSUBSCRIBE = 0x0011;
export const ZOO_ZAP_METHOD_ACK = 0x0012;
export const ZOO_ZAP_METHOD_EVENT_PUSH = 0x0013;

const ZAP_HEADER_SIZE = 16;
const ZAP_REQ_FIXED_SIZE = 28;
const ZAP_RESP_FIXED_SIZE = 20;
const ZAP_REQ_HEADER_SIZE = ZAP_HEADER_SIZE + ZAP_REQ_FIXED_SIZE; // 44
const ZAP_RESP_HEADER_SIZE = ZAP_HEADER_SIZE + ZAP_RESP_FIXED_SIZE; // 36
const ZAP_VERSION_2 = 2;
const ZAP_FLAGS_ROUTER = 200 << 8;
const EMPTY = new Uint8Array(0);

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export interface ZapRequestCall {
  method: number;
  promiseId: number;
  target?: number;
  cap?: Uint8Array;
  payload?: Uint8Array;
}

export interface ZapResponseEnvelope {
  status: number;
  promiseId: number;
  body: Uint8Array;
}

export interface ZapSubscribeAck {
  version: number;
  subId: number;
  latestSeq: number;
}

export interface ZapEventPush {
  opcode: number;
  version: number;
  seq: number;
  subId: number;
  topic: string;
  payload: Uint8Array;
}

export interface ZooWebSocketLike {
  binaryType: string;
  readonly readyState: number;
  send(data: Uint8Array | ArrayBuffer): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null;
}

export type ZooWebSocketCtor = new (url: string) => ZooWebSocketLike;

/** Resolves the canonical org token (defaults to `hanzo`). */
export function resolveZooOrg(org?: string): string {
  const trimmed = org?.trim();
  return trimmed ? trimmed : ZOO_ZAP_DEFAULT_ORG;
}

/** Builds canonical public and private ZAP subjects for an org. */
export function zooRealtimeSubjects(org?: string): ZooRealtimeSubjects {
  const resolved = resolveZooOrg(org);
  return {
    public: `t-${resolved}-zoo.public`,
    private: `t-${resolved}-zoo.private`,
  };
}

/** Returns the target ZAP subject for public or org-private Zoo events. */
export function zooSubject(org?: string, includePrivate?: boolean): string {
  const subjects = zooRealtimeSubjects(org);
  return includePrivate ? subjects.private : subjects.public;
}

/** Converts an HTTP(S) API base URL into its WS(S) origin. */
export function toWebSocketBase(base: string): string {
  const clean = base.replace(/\/+$/, '');
  if (clean.startsWith('https://')) return `wss://${clean.slice(8)}`;
  if (clean.startsWith('http://')) return `ws://${clean.slice(7)}`;
  return clean;
}

/** Builds canonical ZAP realtime configuration for a base URL and optional org. */
export function zooRealtimeConfig(base: string, org?: string): ZooRealtimeConfig {
  const clean = base.replace(/\/+$/, '');
  return {
    protocol: ZOO_ZAP_PROTOCOL,
    endpoint: `${clean}${ZOO_ZAP_ENDPOINT}`,
    wsEndpoint: `${toWebSocketBase(clean)}${ZOO_ZAP_WS_ENDPOINT}`,
    subjects: zooRealtimeSubjects(org),
  };
}

/** Strips any leading `Bearer ` scheme prefix before placing raw token bytes into ZAP `Cap`. */
export function stripBearerPrefix(token: string): string {
  const trimmed = token.trim();
  if (trimmed.length >= 7 && trimmed.slice(0, 7).toLowerCase() === 'bearer ') {
    return trimmed.slice(7).trim();
  }
  return trimmed;
}

/** Encodes a ZAP v2 Router Request envelope (44B header + cap + payload, LE). */
export function buildZapRequest(call: ZapRequestCall): Uint8Array {
  const cap = call.cap ?? EMPTY;
  const payload = call.payload ?? EMPTY;
  const total = ZAP_REQ_HEADER_SIZE + cap.byteLength + payload.byteLength;
  const buf = new Uint8Array(total);
  const dv = new DataView(buf.buffer);

  buf[0] = 0x5a; // 'Z'
  buf[1] = 0x41; // 'A'
  buf[2] = 0x50; // 'P'
  buf[3] = 0x00;
  dv.setUint16(4, ZAP_VERSION_2, true);
  dv.setUint16(6, ZAP_FLAGS_ROUTER, true);
  dv.setUint32(8, ZAP_HEADER_SIZE, true);
  dv.setUint32(12, total, true);

  dv.setUint32(16, call.method >>> 0, true);
  dv.setUint32(20, call.promiseId >>> 0, true);
  dv.setUint32(24, (call.target ?? 0) >>> 0, true);

  let dataPos = ZAP_REQ_HEADER_SIZE;
  if (cap.byteLength > 0) {
    const capFieldAbs = 28;
    dv.setUint32(capFieldAbs, dataPos - capFieldAbs, true);
    dv.setUint32(capFieldAbs + 4, cap.byteLength, true);
    buf.set(cap, dataPos);
    dataPos += cap.byteLength;
  }
  if (payload.byteLength > 0) {
    const payFieldAbs = 36;
    dv.setUint32(payFieldAbs, dataPos - payFieldAbs, true);
    dv.setUint32(payFieldAbs + 4, payload.byteLength, true);
    buf.set(payload, dataPos);
  }
  return buf;
}

/** Decodes a ZAP v2 Router Response envelope (36B header + body, zero-copy subarray). */
export function parseZapResponse(raw: Uint8Array): ZapResponseEnvelope {
  if (raw.byteLength < ZAP_RESP_HEADER_SIZE) {
    throw new RangeError('zap: truncated response envelope');
  }
  if (raw[0] !== 0x5a || raw[1] !== 0x41 || raw[2] !== 0x50 || raw[3] !== 0x00) {
    throw new Error('zap: invalid response magic');
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const root = dv.getUint32(8, true);
  if (root + ZAP_RESP_FIXED_SIZE > raw.byteLength) {
    throw new RangeError('zap: invalid response root offset');
  }
  const status = dv.getUint32(root, true);
  const promiseId = dv.getUint32(root + 4, true);
  const bodyFieldAbs = root + 12;
  const rel = dv.getUint32(bodyFieldAbs, true);
  const bodyLen = dv.getUint32(bodyFieldAbs + 4, true);
  if (bodyLen === 0) {
    return { status, promiseId, body: EMPTY };
  }
  const bodyStart = bodyFieldAbs + rel;
  if (bodyStart + bodyLen > raw.byteLength) {
    throw new RangeError('zap: response body out of bounds');
  }
  return { status, promiseId, body: raw.subarray(bodyStart, bodyStart + bodyLen) };
}

/** Encodes opcode 0x0010 Subscribe payload: [u8 1][u32 sub_id][u64 cursor_seq][u16 topic_len][topic]. */
export function encodeZapSubscribe(subId: number, cursorSeq: number | bigint, topic: string): Uint8Array {
  const topicBytes = textEncoder.encode(topic);
  const topicLen = Math.min(topicBytes.byteLength, 0xffff);
  const buf = new Uint8Array(15 + topicLen);
  const dv = new DataView(buf.buffer);
  buf[0] = ZOO_ZAP_WIRE_VERSION;
  dv.setUint32(1, subId >>> 0, true);
  dv.setBigUint64(5, toUint64(cursorSeq), true);
  dv.setUint16(13, topicLen, true);
  buf.set(topicBytes.subarray(0, topicLen), 15);
  return buf;
}

/** Decodes Subscribe ack body: [u8 1][u32 sub_id][u64 latest_seq]. */
export function decodeZapSubscribeAck(raw: Uint8Array): ZapSubscribeAck {
  if (raw.byteLength < 13 || raw[0] !== ZOO_ZAP_WIRE_VERSION) {
    throw new RangeError('zap: invalid subscribe ack payload');
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  return {
    version: raw[0],
    subId: dv.getUint32(1, true),
    latestSeq: Number(dv.getBigUint64(5, true)),
  };
}

/** Encodes opcode 0x0012 Ack payload: [u8 1][u64 seq]. */
export function encodeZapAck(seq: number | bigint): Uint8Array {
  const buf = new Uint8Array(9);
  const dv = new DataView(buf.buffer);
  buf[0] = ZOO_ZAP_WIRE_VERSION;
  dv.setBigUint64(1, toUint64(seq), true);
  return buf;
}

/** Checks whether a ZAP response body begins with the 0x0013 EventPush opcode. */
export function isZapEventPush(body: Uint8Array): boolean {
  if (body.byteLength < 23) return false;
  const dv = new DataView(body.buffer, body.byteOffset, body.byteLength);
  return dv.getUint32(0, true) === ZOO_ZAP_METHOD_EVENT_PUSH;
}

/** Decodes opcode 0x0013 EventPush body. */
export function decodeZapEventPush(raw: Uint8Array): ZapEventPush {
  if (raw.byteLength < 23) {
    throw new RangeError('zap: truncated event push');
  }
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const opcode = dv.getUint32(0, true);
  if (opcode !== ZOO_ZAP_METHOD_EVENT_PUSH) {
    throw new Error(`zap: unexpected push opcode 0x${opcode.toString(16)}`);
  }
  const version = raw[4];
  if (version !== ZOO_ZAP_WIRE_VERSION) {
    throw new Error(`zap: unsupported wire version ${version}`);
  }
  const seq = Number(dv.getBigUint64(5, true));
  const subId = dv.getUint32(13, true);
  const topicLen = dv.getUint16(17, true);
  const topicEnd = 19 + topicLen;
  if (topicEnd + 4 > raw.byteLength) {
    throw new RangeError('zap: truncated event push topic');
  }
  const topic = textDecoder.decode(raw.subarray(19, topicEnd));
  const payloadLen = dv.getUint32(topicEnd, true);
  const payloadStart = topicEnd + 4;
  if (payloadStart + payloadLen > raw.byteLength) {
    throw new RangeError('zap: truncated event push payload');
  }
  return {
    opcode,
    version,
    seq,
    subId,
    topic,
    payload: raw.subarray(payloadStart, payloadStart + payloadLen),
  };
}

/**
 * Parses a POST /v1/zap binary response body, accepting either a single raw
 * ZAP v2 response envelope ("ZAP\0"...) or a length-prefixed sequence of
 * [u32 LE len][envelope]... frames.
 */
export function parseZapFrames(raw: Uint8Array): ZapResponseEnvelope[] {
  if (raw.byteLength === 0) return [];
  if (
    raw.byteLength >= 4 &&
    raw[0] === 0x5a &&
    raw[1] === 0x41 &&
    raw[2] === 0x50 &&
    raw[3] === 0x00
  ) {
    return [parseZapResponse(raw)];
  }
  const out: ZapResponseEnvelope[] = [];
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  let off = 0;
  while (off < raw.byteLength) {
    if (off + 4 > raw.byteLength) {
      throw new RangeError('zap: truncated length prefix');
    }
    const frameLen = dv.getUint32(off, true);
    off += 4;
    if (frameLen === 0 || off + frameLen > raw.byteLength) {
      throw new RangeError('zap: truncated framed envelope');
    }
    out.push(parseZapResponse(raw.subarray(off, off + frameLen)));
    off += frameLen;
  }
  return out;
}

/** Converts a decoded 0x0013 EventPush into a typed ZooStreamEvent. */
export function decodeZooStreamEvent<T = unknown>(push: ZapEventPush): ZooStreamEvent<T> {
  const rawData = textDecoder.decode(push.payload);
  let parsed: unknown = null;
  if (rawData) {
    try {
      parsed = JSON.parse(rawData) as unknown;
    } catch {
      parsed = rawData;
    }
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    const ev: ZooStreamEvent<T> = {
      seq: push.seq,
      topic: push.topic,
      event: typeof obj.event === 'string' && obj.event ? obj.event : 'message',
      data: ('data' in obj ? obj.data : obj) as T,
      rawData,
    };
    if (typeof obj.org === 'string') ev.org = obj.org;
    if (typeof obj.family === 'string') ev.family = obj.family;
    if (typeof obj.species === 'string') ev.species = obj.species;
    if (typeof obj.generation === 'string') ev.generation = obj.generation;
    if (typeof obj.visibility === 'string') ev.visibility = obj.visibility;
    if (typeof obj.timestamp === 'string') ev.timestamp = obj.timestamp;
    return ev;
  }
  return {
    seq: push.seq,
    topic: push.topic,
    event: 'message',
    data: parsed as T,
    rawData,
  };
}

/** Converts WebSocket message payloads (ArrayBuffer, TypedArray, Blob) into Uint8Array. */
export async function toUint8Array(data: unknown): Promise<Uint8Array | null> {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (data && typeof (data as { arrayBuffer?: () => Promise<ArrayBuffer> }).arrayBuffer === 'function') {
    const ab = await (data as { arrayBuffer: () => Promise<ArrayBuffer> }).arrayBuffer();
    return new Uint8Array(ab);
  }
  return null;
}

/** Encodes a UTF-8 string to bytes (used for ZAP capability tokens). */
export function encodeUtf8(s: string): Uint8Array {
  return textEncoder.encode(s);
}

/** Decodes UTF-8 bytes to string (used for ZAP error bodies). */
export function decodeUtf8(raw: Uint8Array): string {
  return textDecoder.decode(raw);
}

function toUint64(v: number | bigint): bigint {
  if (typeof v === 'bigint') return v < 0n ? 0n : v;
  if (!Number.isFinite(v) || v <= 0) return 0n;
  return BigInt(Math.floor(v));
}
