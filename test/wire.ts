// A fetch that answers from a script and records what it was asked.
//
// The hand-written capability clients speak HTTP directly, so what has to be
// proved about them is what goes out and what is made of what comes back.
// Nothing here mocks the SDK: the client under test is the one the build
// publishes, reached the way a consumer reaches it, and only the network is
// replaced.

import { test as bunTest } from 'bun:test';
import { createRequire } from 'node:module';

export const hanzoai = createRequire(import.meta.url)('hanzoai');

/** Test context helper matching `t.after(fn)` cleanup semantics under `bun test`. */
export interface TestContext {
  after(fn: () => void | Promise<void>): void;
}

export function test(name: string, fn: (t: TestContext) => void | Promise<void>): void {
  bunTest(name, async () => {
    const cleanups: Array<() => void | Promise<void>> = [];
    const ctx: TestContext = {
      after(cb) {
        cleanups.push(cb);
      },
    };
    try {
      await fn(ctx);
    } finally {
      for (const cb of cleanups.reverse()) {
        await cb();
      }
    }
  });
}

/** A minted token, so a test that is not about auth does not have to script one. */
export const TOKEN = { access_token: 'tok-1', expires_in: 3600 };

export interface WireStep {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}

export interface RecordedRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

export type WireLog = RecordedRequest[] & { restore: () => void };

/**
 * Install a fetch that answers each call with the next entry of `script`.
 *
 * An entry is `{status, body, headers}`; `body` is serialized as JSON unless it
 * is already a string. Returns the array every request is recorded into, and a
 * `restore` to put the real fetch back.
 */
export function wire(script: WireStep[]): WireLog {
  const sent = [] as unknown as WireLog;
  const real = globalThis.fetch;
  let n = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    // axios's fetch adapter hands over a Request and no init; the capabilities
    // hand over a URL and an init. One record either way.
    const req = input instanceof Request ? input : undefined;
    const url = req ? req.url : String(input);
    const method = init.method ?? req?.method ?? 'GET';
    const step = script[n++];
    if (!step) throw new Error(`wire: no answer scripted for ${method} ${url}`);
    sent.push({
      url,
      method,
      headers: req
        ? Object.fromEntries(req.headers)
        : ((init.headers as Record<string, string> | undefined) ?? {}),
      body: req ? (await req.text()) || undefined : init.body,
    });
    const body =
      typeof step.body === 'string' || step.body === undefined
        ? (step.body ?? '')
        : JSON.stringify(step.body);
    return new Response(body, {
      status: step.status ?? 200,
      headers: { 'content-type': 'application/json', ...(step.headers ?? {}) },
    });
  }) as typeof fetch;
  sent.restore = () => {
    globalThis.fetch = real;
  };
  return sent;
}

/** A client whose whole configuration is the test's, never the environment's. */
export const client = (options: Record<string, unknown> = {}) =>
  new hanzoai.Client({
    id: 'cid',
    secret: 'csec',
    base: 'https://api.hanzo.ai',
    issuer: 'https://hanzo.id',
    resource: 'https://api.hanzo.ai',
    ...options,
  });

/** The JSON a recorded request carried. */
export const json = (request: RecordedRequest) => JSON.parse(String(request.body));

/**
 * The package's Configuration, sending through axios's fetch adapter so the
 * generated client's requests reach the scripted fetch above.
 */
export const configuration = (options: Record<string, unknown> = {}) =>
  new hanzoai.Configuration({
    basePath: 'https://api.hanzo.ai',
    accessToken: 'tok-1',
    baseOptions: { adapter: 'fetch' },
    ...options,
  });

/** The query terms a recorded request carried. */
export const terms = (request: RecordedRequest) =>
  Object.fromEntries(new URL(request.url).searchParams);
