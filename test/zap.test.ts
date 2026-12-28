import { test } from "bun:test";
import assert from "node:assert/strict";
import { zap } from "../dist/hanzo.js";

function buildResponseEnvelope(status, promiseId, body = new Uint8Array(0)) {
  const total = 36 + body.byteLength;
  const buf = new Uint8Array(total);
  const dv = new DataView(buf.buffer);
  buf.set([0x5a, 0x41, 0x50, 0x00], 0);
  dv.setUint16(4, 2, true);
  dv.setUint16(6, 200 << 8, true);
  dv.setUint32(8, 16, true);
  dv.setUint32(12, total, true);
  dv.setUint32(16, status >>> 0, true);
  dv.setUint32(20, promiseId >>> 0, true);
  if (body.byteLength > 0) {
    dv.setUint32(28, 8, true);
    dv.setUint32(32, body.byteLength, true);
    buf.set(body, 36);
  }
  return buf;
}

function parseRequestEnvelope(raw) {
  const b = new Uint8Array(raw);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const method = dv.getUint32(16, true);
  const promiseId = dv.getUint32(20, true);
  const capRel = dv.getUint32(28, true);
  const capLen = dv.getUint32(32, true);
  const cap = capLen > 0 ? b.subarray(28 + capRel, 28 + capRel + capLen) : new Uint8Array(0);
  const payRel = dv.getUint32(36, true);
  const payLen = dv.getUint32(40, true);
  const payload = payLen > 0 ? b.subarray(36 + payRel, 36 + payRel + payLen) : new Uint8Array(0);
  return { method, promiseId, cap, payload };
}

function makeFakeTicket(idByte = 1) {
  // Valid "ZPT1" ticket blob (>= 56 bytes: 4B magic + 12B nonce + 40B ciphertext/tag).
  const out = new Uint8Array(64);
  out.set([0x5a, 0x50, 0x54, 0x31], 0); // "ZPT1"
  out.fill(idByte, 4);
  return out;
}

test("hanzoai zap namespace ships zero-JSON binary /v1/zap codecs & HanzoZapClient", async () => {
  assert.equal(zap.Method.TICKET, 0x0003);

  const rawSub = zap.encodeSubscribeReq({
    version: zap.WIRE_VERSION,
    subId: 7,
    cursorSeq: 42n,
    topic: "science.run.completed",
  });
  assert.equal(rawSub.byteLength, 36);
  assert.deepEqual(zap.decodeSubscribeReq(rawSub), {
    version: 1,
    subId: 7,
    cursorSeq: 42n,
    topic: "science.run.completed",
  });

  // Ticket codec validation
  assert.equal(zap.encodeTicketReq().byteLength, 0);
  const t0 = makeFakeTicket(0x2a);
  assert.equal(zap.isSessionTicket(t0), true);
  assert.equal(zap.isSessionTicket(new Uint8Array([0x5a, 0x50, 0x54, 0x31])), false);
  assert.equal(zap.isSessionTicket(new Uint8Array(64)), false);
  const decTicket = zap.decodeTicketResp(t0, 300_000, 1_000);
  assert.deepEqual(decTicket.raw, t0);
  assert.equal(decTicket.issuedAtMs, 1_000);
  assert.equal(decTicket.expiresAtMs, 301_000);
  assert.throws(() => zap.decodeTicketResp(new Uint8Array(64)), /invalid ZPT1/);

  class MockWS extends EventTarget {
    binaryType = "arraybuffer";
    constructor(url) {
      super();
      assert.equal(url, "wss://api.hanzo.ai/v1/ws");
      queueMicrotask(() => this.dispatchEvent(new Event("open")));
    }
    send(frame) {
      const { method, promiseId } = parseRequestEnvelope(frame);
      if (method === zap.Method.AUTH) {
        const body = zap.encodeAuthAck({ version: 1, sessionId: 5n, org: "hanzo", subject: "z" });
        this.emit(buildResponseEnvelope(200, promiseId, body));
      } else if (method === zap.Method.TICKET) {
        this.emit(buildResponseEnvelope(200, promiseId, makeFakeTicket(1)));
      } else if (method === zap.Method.SUBSCRIBE) {
        const ack = zap.encodeSubscribeAck({ version: 1, subId: 1, latestSeq: 3n });
        this.emit(buildResponseEnvelope(200, promiseId, ack));
        const ev = zap.encodeEventPush({
          opcode: zap.Method.EVENT_PUSH,
          version: 1,
          seq: 4n,
          subId: 1,
          topic: "network.task.available",
          payload: new TextEncoder().encode("shard-4"),
        });
        this.emit(buildResponseEnvelope(200, promiseId, ev));
      } else if (method === zap.Method.UNSUBSCRIBE) {
        this.emit(buildResponseEnvelope(200, promiseId, new Uint8Array([1, 1])));
      }
    }
    emit(buf) {
      this.dispatchEvent(
        new MessageEvent("message", {
          data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
        }),
      );
    }
    close() {}
  }

  const client = new zap.HanzoZapClient({
    getToken: () => "tok-sdk",
    preferWebTransport: false,
    WebSocketImpl: MockWS,
  });

  const got = [];
  const unsub = await client.on("network.task.available", (ev) => got.push(ev));
  assert.equal(client.session.org, "hanzo");
  assert.ok(client.ticket);
  assert.equal(zap.isSessionTicket(client.ticket.raw), true);
  assert.equal(got.length, 1);
  assert.equal(got[0].seq, 4n);
  assert.equal(new TextDecoder().decode(got[0].payload), "shard-4");
  await unsub();
  client.close();
});

test("HanzoZapClient auto-mints ZPT1 ticket, caches it for POST /v1/zap & WS reconnects, refreshes before expiry, and falls back on 401", async () => {
  let nowMs = 1_000_000;
  let ticketCounter = 0;
  let activeTicketByte = 0;
  const wsInstances = [];
  const authCapsSeen = [];
  const httpCapsSeen = [];
  let tokenCalls = 0;

  class ReconnectMockWS extends EventTarget {
    binaryType = "arraybuffer";
    constructor(url) {
      super();
      assert.equal(url, "wss://api.hanzo.ai/v1/ws");
      wsInstances.push(this);
      queueMicrotask(() => this.dispatchEvent(new Event("open")));
    }
    send(frame) {
      const { method, promiseId, cap } = parseRequestEnvelope(frame);
      if (method === zap.Method.AUTH) {
        authCapsSeen.push(new Uint8Array(cap));
        if (zap.isSessionTicket(cap)) {
          // Reject stale/rotated tickets with 401 and close socket (matching zapmux.go runWSSession).
          if (cap[4] !== activeTicketByte) {
            this.emit(buildResponseEnvelope(401, promiseId, new TextEncoder().encode("expired ticket")));
            queueMicrotask(() => this.dispatchEvent(new Event("close")));
            return;
          }
        } else {
          assert.equal(new TextDecoder().decode(cap), "iam-bearer-token");
        }
        const body = zap.encodeAuthAck({ version: 1, sessionId: 9n, org: "hanzo", subject: "z" });
        this.emit(buildResponseEnvelope(200, promiseId, body));
      } else if (method === zap.Method.TICKET) {
        ticketCounter++;
        activeTicketByte = ticketCounter;
        this.emit(buildResponseEnvelope(200, promiseId, makeFakeTicket(activeTicketByte)));
      } else if (method === zap.Method.PING) {
        const body = zap.encodePingAck({ version: 1, serverNs: 12345n });
        this.emit(buildResponseEnvelope(200, promiseId, body));
      }
    }
    emit(buf) {
      this.dispatchEvent(
        new MessageEvent("message", {
          data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
        }),
      );
    }
    drop() {
      this.dispatchEvent(new Event("close"));
    }
    close() {}
  }

  const fetchMock = async (url, init) => {
    assert.equal(url, "https://api.hanzo.ai/v1/zap");
    assert.equal(init.method, "POST");
    assert.equal(init.headers["Content-Type"], zap.CONTENT_TYPE);
    const { method, promiseId, cap } = parseRequestEnvelope(init.body);
    httpCapsSeen.push({ method, cap: new Uint8Array(cap) });

    let resp;
    if (method === zap.Method.TICKET) {
      assert.equal(new TextDecoder().decode(cap), "iam-bearer-token");
      ticketCounter++;
      activeTicketByte = ticketCounter;
      resp = buildResponseEnvelope(200, promiseId, makeFakeTicket(activeTicketByte));
    } else if (method === zap.Method.PING) {
      if (zap.isSessionTicket(cap) && cap[4] !== activeTicketByte) {
        resp = buildResponseEnvelope(401, promiseId, new TextEncoder().encode("expired ticket"));
      } else {
        resp = buildResponseEnvelope(200, promiseId, zap.encodePingAck({ version: 1, serverNs: 99n }));
      }
    } else {
      resp = buildResponseEnvelope(404, promiseId);
    }
    return {
      ok: true,
      status: 200,
      async arrayBuffer() {
        return resp.buffer.slice(resp.byteOffset, resp.byteOffset + resp.byteLength);
      },
    };
  };

  const client = new zap.HanzoZapClient({
    getToken: () => {
      tokenCalls++;
      return "iam-bearer-token";
    },
    preferWebTransport: false,
    ticketTtlMs: 300_000,
    ticketRefreshMarginMs: 60_000,
    now: () => nowMs,
    WebSocketImpl: ReconnectMockWS,
    fetchImpl: fetchMock,
  });

  // 1. Initial connect authenticates with IAM bearer and automatically mints ZPT1 ticket #1.
  await client.connect();
  assert.equal(authCapsSeen.length, 1);
  assert.equal(new TextDecoder().decode(authCapsSeen[0]), "iam-bearer-token");
  assert.equal(ticketCounter, 1);
  assert.equal(client.ticket.raw[4], 1);
  assert.equal(tokenCalls, 1);

  // 2. Subsequent POST /v1/zap call presents cached ZPT1 ticket #1 without calling getToken()!
  const httpResp1 = await client.callHttp(zap.Method.PING);
  assert.equal(httpResp1.status, 200);
  assert.equal(httpCapsSeen.length, 1);
  assert.equal(zap.isSessionTicket(httpCapsSeen[0].cap), true);
  assert.equal(httpCapsSeen[0].cap[4], 1);
  assert.equal(tokenCalls, 1);

  // 3. Drop WS and reconnect -> presents cached ZPT1 ticket #1 directly (zero IAM bearer send!).
  wsInstances[0].drop();
  await client.connect();
  assert.equal(authCapsSeen.length, 2);
  assert.equal(zap.isSessionTicket(authCapsSeen[1]), true);
  assert.equal(authCapsSeen[1][4], 1);
  assert.equal(ticketCounter, 1); // still fresh, no redundant mint!
  assert.equal(tokenCalls, 1);

  // 4. Advance clock into refresh margin (245s elapsed out of 300s TTL -> within 60s refresh window).
  //    Next callHttp proactively refreshes ticket #2 and presents ticket #2!
  nowMs += 245_000;
  const httpResp2 = await client.callHttp(zap.Method.PING);
  assert.equal(httpResp2.status, 200);
  assert.equal(ticketCounter, 2);
  assert.equal(client.ticket.raw[4], 2);
  assert.equal(httpCapsSeen[httpCapsSeen.length - 1].cap[4], 2);

  // 5. Simulate server ticket key rotation: cached ticket #2 becomes invalid (server expects #99).
  //    POST /v1/zap gets 401 with ticket #2, clears cache, and transparently retries with bearer!
  activeTicketByte = 99;
  const httpResp3 = await client.callHttp(zap.Method.PING);
  assert.equal(httpResp3.status, 200);
  assert.equal(zap.isSessionTicket(httpCapsSeen[httpCapsSeen.length - 2].cap), true);
  assert.equal(new TextDecoder().decode(httpCapsSeen[httpCapsSeen.length - 1].cap), "iam-bearer-token");
  // Wait a microtask for background refresh to finish minting ticket #3
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(client.ticket.raw[4], 3);

  // 6. Simulate server ticket key rotation before WS reconnect:
  //    Reconnect presents stale ticket #3 -> server returns 401 + closes socket ->
  //    client clears cache, opens fresh socket with IAM bearer, and mints fresh ticket #4!
  activeTicketByte = 88;
  wsInstances[wsInstances.length - 1].drop();
  await client.connect();
  assert.equal(zap.isSessionTicket(authCapsSeen[authCapsSeen.length - 2]), true);
  assert.equal(authCapsSeen[authCapsSeen.length - 2][4], 3);
  assert.equal(new TextDecoder().decode(authCapsSeen[authCapsSeen.length - 1]), "iam-bearer-token");
  assert.equal(client.ticket.raw[4], 4);

  client.close();
});

test("HanzoZapClient HTTP-only flow auto-mints ZPT1 ticket on demand and degrades cleanly on 404", async () => {
  // Part A: HTTP-only auto-minting without ever opening WS/WT
  let minted = 0;
  const seen = [];
  const fetchWithTickets = async (_url, init) => {
    const { method, promiseId, cap } = parseRequestEnvelope(init.body);
    seen.push({ method, isTicket: zap.isSessionTicket(cap) });
    const resp =
      method === zap.Method.TICKET
        ? buildResponseEnvelope(200, promiseId, makeFakeTicket(++minted))
        : buildResponseEnvelope(200, promiseId, zap.encodePingAck({ version: 1, serverNs: 1n }));
    return {
      ok: true,
      status: 200,
      async arrayBuffer() {
        return resp.buffer.slice(resp.byteOffset, resp.byteOffset + resp.byteLength);
      },
    };
  };

  const httpClient = new zap.HanzoZapClient({
    getToken: () => "bearer-http",
    fetchImpl: fetchWithTickets,
  });
  await httpClient.callHttp(zap.Method.PING);
  await httpClient.callHttp(zap.Method.PING);
  assert.equal(minted, 1);
  assert.deepEqual(seen, [
    { method: zap.Method.TICKET, isTicket: false },
    { method: zap.Method.PING, isTicket: true },
    { method: zap.Method.PING, isTicket: true },
  ]);

  // Part B: Legacy server returning 404 for Method.TICKET degrades cleanly without retrying TICKET
  let ticketAttempts = 0;
  const fetchLegacy = async (_url, init) => {
    const { method, promiseId } = parseRequestEnvelope(init.body);
    if (method === zap.Method.TICKET) {
      ticketAttempts++;
      const r404 = buildResponseEnvelope(404, promiseId, new TextEncoder().encode("unknown ZAP method"));
      return {
        ok: true,
        status: 200,
        async arrayBuffer() {
          return r404.buffer.slice(r404.byteOffset, r404.byteOffset + r404.byteLength);
        },
      };
    }
    const ok = buildResponseEnvelope(200, promiseId, zap.encodePingAck({ version: 1, serverNs: 2n }));
    return {
      ok: true,
      status: 200,
      async arrayBuffer() {
        return ok.buffer.slice(ok.byteOffset, ok.byteOffset + ok.byteLength);
      },
    };
  };

  const legacyClient = new zap.HanzoZapClient({
    getToken: () => "bearer-legacy",
    fetchImpl: fetchLegacy,
  });
  const r1 = await legacyClient.callHttp(zap.Method.PING);
  const r2 = await legacyClient.callHttp(zap.Method.PING);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.equal(ticketAttempts, 1);
  assert.equal(legacyClient.ticket, null);
});
