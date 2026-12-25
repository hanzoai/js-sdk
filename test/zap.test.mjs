import test from "node:test";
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

test("hanzoai zap namespace ships zero-JSON binary /v1/zap codecs & HanzoZapClient", async () => {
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

  class MockWS extends EventTarget {
    binaryType = "arraybuffer";
    constructor(url) {
      super();
      assert.equal(url, "wss://api.hanzo.ai/v1/ws");
      queueMicrotask(() => this.dispatchEvent(new Event("open")));
    }
    send(frame) {
      const b = new Uint8Array(frame);
      const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
      const method = dv.getUint32(16, true);
      const promiseId = dv.getUint32(20, true);
      if (method === zap.Method.AUTH) {
        const body = zap.encodeAuthAck({ version: 1, sessionId: 5n, org: "hanzo", subject: "z" });
        this.emit(buildResponseEnvelope(200, promiseId, body));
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
  assert.equal(got.length, 1);
  assert.equal(got[0].seq, 4n);
  assert.equal(new TextDecoder().decode(got[0].payload), "shard-4");
  await unsub();
  client.close();
});
