// zoo — unit + local HTTP mock server tests for client.zoo (/v1/zoo/*).

import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { createRequire } from 'node:module';

const hanzoai = createRequire(import.meta.url)('hanzoai');

function startMockServer() {
  const calls = [];
  let failAuthOnce = false;
  let sseHold = false;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const rawBody = Buffer.concat(chunks).toString('utf8');
    const parsedBody = rawBody ? (() => { try { return JSON.parse(rawBody); } catch { return rawBody; } })() : undefined;

    calls.push({
      method: req.method,
      pathname: url.pathname,
      query: Object.fromEntries(url.searchParams.entries()),
      headers: req.headers,
      body: parsedBody,
    });

    if (url.pathname === '/v1/iam/oauth/token') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ access_token: failAuthOnce ? 'tok-fresh' : 'tok-initial', expires_in: 3600 }));
      return;
    }

    if (failAuthOnce && req.headers.authorization === 'Bearer tok-initial') {
      res.writeHead(401, { 'content-type': 'application/json', 'x-request-id': 'req-401' });
      res.end(JSON.stringify({ code: 'expired_token', detail: 'token expired' }));
      return;
    }

    if (url.pathname === '/v1/zoo/stream') {
      if (url.searchParams.get('org') === 'forbidden') {
        res.writeHead(403, { 'content-type': 'application/json', 'x-request-id': 'req-403' });
        res.end(JSON.stringify({ code: 'forbidden', detail: 'private scope refused' }));
        return;
      }
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      });
      res.write(': keepalive comment\n\n');
      res.write('event: snapshot\ndata: {"visibility":"public","families":[{"id":"zen"}]}\n\n');
      // Split a UTF-8 character (× = 0xC3 0x97) across two chunks to test incremental decoding.
      const frame2 = Buffer.from(
        'id: 42\nevent: generation_updated\ndata: {"id":"zen7","stage":"gating","title":"Hanzo × Zoo"}\n\n',
        'utf8',
      );
      const splitAt = frame2.indexOf(0xc3) + 1;
      res.write(frame2.subarray(0, splitAt));
      setTimeout(() => {
        if (!res.writableEnded) {
          res.write(frame2.subarray(splitAt));
          res.write(
            'id: 43\nevent: status_update\ndata: {"id":"upd_1",\ndata: "title":"12/12 BF16 gate pass"}\n\n',
          );
          if (!sseHold) res.end();
        }
      }, 15);
      return;
    }

    const reply = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json', 'x-request-id': 'req-zoo-1' });
      res.end(JSON.stringify(body));
    };

    switch (`${req.method} ${url.pathname}`) {
      case 'GET /v1/zoo/overview':
        return reply(200, {
          visibility: url.searchParams.get('include_private') === 'true' ? 'private_included' : 'public',
          models: { total: 65, by_family: { 'Zen 6': 5, 'Zen 7': 4 } },
          studies_total: 12,
          runs_total: 439,
          datasets_total: 62,
          confirmed_improvements: 9,
          falsifications: 3,
          scientific_credit: 12,
          satori_milestones: [],
          federated: { mode: 'spec_and_reference', recorded_rounds: 0, specs: ['ZIP-0410'], governance_url: 'https://zips.zoo.ngo' },
          memory_banks: { total: 4, public_count: 3, endpoint: '/v1/zoo/memory-banks', commons_total: 8, commons_public: 6, commons_endpoint: '/v1/zoo/commons', marketplace_url: 'https://zoo.network' },
          chain: { status: 'live', zoo_chain_id: 200200, zoo_height: 100, zoo_has_quorum: true, hanzo_chain_id: 36963, hanzo_height: 200, hanzo_has_quorum: true, qchain_height: 50, quasar_has_quorum: true },
        });
      case 'GET /v1/zoo/families':
        return reply(200, {
          visibility: 'public',
          data: [{ id: 'zen', species: 'zen', name: 'Zen', generations: [] }],
          total: 1,
          summary: { species_total: 10, generations_total: 24, public_weights: 12, certified_dual_12: 8, active_runs: 4, zen_generations_total: 7, recent_updates_total: 5 },
        });
      case 'GET /v1/zoo/families/zen':
        return reply(200, {
          visibility: 'public',
          family: { id: 'zen', species: 'zen', name: 'Zen', generations: [{ id: 'zen7', stage: 'gating' }] },
          recent_runs: [],
          recent_updates: [],
          experiments_count: 3,
        });
      case 'GET /v1/zoo/families/zen/generations/zen7':
        return reply(200, {
          visibility: 'public',
          family: 'zen',
          species: 'zen',
          generation: { id: 'zen7', family: 'zen', species: 'zen', stage: 'gating', visibility: 'public' },
          benchmarks: {},
          recent_runs: [],
          recent_updates: [],
        });
      case 'PUT /v1/zoo/families/zen/generations/zen7':
        return reply(200, {
          visibility: 'private_included',
          family: 'zen',
          species: 'zen',
          generation: { id: 'zen7', family: 'zen', species: 'zen', stage: parsedBody.stage, owner: parsedBody.owner },
          benchmarks: {},
          recent_runs: [],
          recent_updates: [],
        });
      case 'POST /v1/zoo/families/zen/generations/zen7/updates':
        return reply(200, {
          visibility: 'private_included',
          update: { id: 'upd_99', family: 'zen', species: 'zen', generation: 'zen7', kind: parsedBody.kind, title: parsedBody.title, actor: 'hanzo/z', created_at: '2026-12-27T00:00:00Z' },
        });
      case 'GET /v1/zoo/updates':
        return reply(200, { visibility: 'public', data: [{ id: 'upd_99', family: 'zen', generation: 'zen7', kind: 'gate', title: 'Gate pass' }], total: 1 });
      case 'GET /v1/zoo/models':
        return reply(200, { visibility: 'public', data: [{ id: 'zen6-27b', name: 'Zen 6 27B', family: 'Zen 6', status: 'public' }], total: 1, by_family: { 'Zen 6': 1 } });
      case 'GET /v1/zoo/models/zenlm%2Fzen7-35b-a3b':
        return reply(200, { visibility: 'public', model: { id: 'zenlm/zen7-35b-a3b', name: 'Zen 7 35B-A3B', family: 'Zen 7', status: 'staged' } });
      case 'GET /v1/zoo/runs':
        return reply(200, { visibility: 'public', data: [{ id: 'run_1', model: 'zen7', benchmark: 'mmlu', outcome: 'confirmed' }], total: 1, next_cursor: 'c2' });
      case 'GET /v1/zoo/datasets':
        return reply(200, { visibility: 'public', data: [{ id: 'ds_1', name: 'Zen Bench', domain: 'coding' }], total: 1 });
      case 'GET /v1/zoo/commons':
        return reply(200, { visibility: 'public', data: [{ id: 'art_1', kind: 'mem', scope: 'zoo.network', name: 'Core Skills' }], total: 1, by_kind: { mem: 1 } });
      case 'GET /v1/zoo/commons/art_1':
        return reply(200, { id: 'art_1', kind: 'mem', scope: 'zoo.network', name: 'Core Skills' });
      case 'GET /v1/zoo/memory-banks':
        return reply(200, { visibility: 'public', data: [{ id: 'mb_1', kind: 'mem_episodic', scope: 'zoo.network', name: 'Episodic v2' }], total: 1 });
      case 'GET /v1/zoo/memory-banks/mb_1':
        return reply(200, { id: 'mb_1', kind: 'mem_episodic', scope: 'zoo.network', name: 'Episodic v2' });
      case 'GET /v1/zoo/federated':
        return reply(200, { visibility: 'public', mode: 'spec_and_reference', specifications: [{ id: 'ZIP-0410' }], rounds: [], total_rounds: 0, aggregation: { algorithm: 'trimmed_mean', verified_receipts: 0, rejected_receipts: 0, pending_receipts: 0 }, governance_url: 'https://zips.zoo.ngo' });
      case 'GET /v1/zoo/chain':
        return reply(200, { status: 'live', cached: true, zoo_mainnet: { chain_id: 200200, height: 100, has_quorum: true }, poai_anchors: [], governance: { zips_url: 'https://zips.zoo.ngo', network_url: 'https://zoo.network', key_zips: ['ZIP-0410'] } });
      case 'GET /v1/zoo/health':
        return reply(200, { ok: true, subsystem: 'zoo', upstreams: { research: { status: 'ready' }, models: { status: 'ready' }, chain: { status: 'ready' } } });
      default:
        return reply(404, { code: 'not_found', detail: `unknown route ${req.method} ${url.pathname}` });
    }
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        base: `http://127.0.0.1:${port}`,
        calls,
        setFailAuthOnce: (v) => { failAuthOnce = v; },
        setSseHold: (v) => { sseHold = v; },
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test('zoo covers all 18 REST endpoints, query params, path escaping, and dashboardUrl', async () => {
  const srv = await startMockServer();
  try {
    const c = new hanzoai.Client({ base: srv.base });
    assert.equal(hanzoai.zoo.SPECIES.length, 10);
    assert.equal(c.zoo.dashboardUrl(), `${srv.base}/v1/zoo/dashboard`);

    const ov = await c.zoo.overview({ org: 'hanzo', includePrivate: true });
    assert.equal(ov.visibility, 'private_included');
    assert.equal(ov.models.total, 65);
    assert.deepEqual(srv.calls.at(-1).query, { org: 'hanzo', include_private: 'true' });

    const fams = await c.zoo.families({ species: 'zen', q: 'ternary', org: 'hanzo' });
    assert.equal(fams.summary.species_total, 10);
    assert.deepEqual(srv.calls.at(-1).query, { org: 'hanzo', species: 'zen', q: 'ternary' });

    const fam = await c.zoo.family('zen', { includePrivate: false });
    assert.equal(fam.family.id, 'zen');

    const gen = await c.zoo.generation('zen', 'zen7', { org: 'hanzo' });
    assert.equal(gen.generation.id, 'zen7');

    const updated = await c.zoo.updateGeneration('zen', 'zen7', { stage: 'public', owner: 'zen-release', bf16_gates_passed: 12 });
    assert.equal(updated.generation.stage, 'public');
    assert.equal(srv.calls.at(-1).method, 'PUT');
    assert.equal(srv.calls.at(-1).body.bf16_gates_passed, 12);

    const posted = await c.zoo.postUpdate('zen', 'zen7', { kind: 'gate', title: '12/12 pass', metrics: { pass: 12 } });
    assert.equal(posted.update.id, 'upd_99');
    assert.equal(srv.calls.at(-1).method, 'POST');

    const ups = await c.zoo.updates({ species: 'zen', generation: 'zen7', kind: 'gate', limit: 10 });
    assert.equal(ups.total, 1);
    assert.deepEqual(srv.calls.at(-1).query, { species: 'zen', generation: 'zen7', kind: 'gate', limit: '10' });

    const models = await c.zoo.models({ family: 'Zen 6', status: 'public', q: '27b' });
    assert.equal(models.total, 1);
    assert.deepEqual(srv.calls.at(-1).query, { family: 'Zen 6', status: 'public', q: '27b' });

    const model = await c.zoo.model('zenlm/zen7-35b-a3b');
    assert.equal(model.model.id, 'zenlm/zen7-35b-a3b');

    const runs = await c.zoo.runs({ study: 's1', system: 'zen7', benchmark: 'mmlu', limit: 25, cursor: 'c1' });
    assert.equal(runs.next_cursor, 'c2');
    assert.equal(srv.calls.at(-1).query.system, 'zen7');
    assert.equal(srv.calls.at(-1).query.model, 'zen7');

    const datasets = await c.zoo.datasets({ org: 'hanzo' });
    assert.equal(datasets.total, 1);

    const commons = await c.zoo.commons({ kind: 'mem', scope: 'zoo.network', q: 'core' });
    assert.equal(commons.by_kind.mem, 1);
    const art = await c.zoo.commonsArtifact('art_1');
    assert.equal(art.id, 'art_1');

    const banks = await c.zoo.memoryBanks({ kind: 'mem_episodic', scope: 'zoo.network' });
    assert.equal(banks.total, 1);
    const bank = await c.zoo.memoryBank('mb_1');
    assert.equal(bank.id, 'mb_1');

    const fed = await c.zoo.federated({ org: 'hanzo' });
    assert.equal(fed.mode, 'spec_and_reference');

    const ch = await c.zoo.chain();
    assert.equal(ch.zoo_mainnet.chain_id, 200200);

    const h = await c.zoo.health();
    assert.equal(h.ok, true);
    assert.equal(h.subsystem, 'zoo');
  } finally {
    await srv.close();
  }
});

test('zoo.stream parses event-driven SSE frames, UTF-8 split chunks, multiline data, and AbortSignal', async () => {
  const srv = await startMockServer();
  try {
    const c = new hanzoai.Client({ base: srv.base });
    const received = [];
    for await (const ev of c.zoo.stream({ org: 'hanzo', includePrivate: false, species: 'zen' })) {
      received.push(ev);
    }
    assert.equal(received.length, 3);
    assert.equal(received[0].event, 'snapshot');
    assert.equal(received[0].data.visibility, 'public');
    assert.equal(received[1].id, '42');
    assert.equal(received[1].event, 'generation_updated');
    assert.equal(received[1].data.title, 'Hanzo × Zoo');
    assert.equal(received[2].id, '43');
    assert.equal(received[2].event, 'status_update');
    assert.equal(received[2].data.title, '12/12 BF16 gate pass');

    // Error status raises Fault
    await assert.rejects(async () => {
      for await (const _ of c.zoo.stream({ org: 'forbidden' })) {
        // unreachable
      }
    }, (err) => err instanceof hanzoai.answer.Fault && err.status === 403 && err.code === 'forbidden');

    // AbortSignal cleanly cancels an open stream
    srv.setSseHold(true);
    const ac = new AbortController();
    const got = [];
    await assert.rejects(async () => {
      for await (const ev of c.zoo.stream({ signal: ac.signal })) {
        got.push(ev);
        ac.abort();
      }
    }, (err) => err.name === 'AbortError');
    assert.equal(got.length, 1);
  } finally {
    await srv.close();
  }
});

test('zoo attaches IAM Bearer token and refreshes once on 401 when credentials are configured', async () => {
  const srv = await startMockServer();
  try {
    const c = new hanzoai.Client({ id: 'cid', secret: 'csec', base: srv.base, issuer: srv.base });
    const h = await c.zoo.health();
    assert.equal(h.ok, true);
    assert.equal(srv.calls.at(-1).headers.authorization, 'Bearer tok-initial');

    // Trigger 401 -> automatic token refresh and retry
    srv.setFailAuthOnce(true);
    const ov = await c.zoo.overview();
    assert.equal(ov.models.total, 65);
    assert.equal(srv.calls.at(-1).headers.authorization, 'Bearer tok-fresh');
  } finally {
    await srv.close();
  }
});
