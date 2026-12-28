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
          res.write(
            'id: 44\nevent: lease_claimed\ndata: {"family":"zen","generation":"zen7","track":"","mode":"exclusive","active":true,"holder":"agent-1","fencing_token":1}\n\n',
          );
          res.write(
            'id: 45\nevent: lease_renewed\ndata: {"family":"zen","generation":"zen7","track":"","mode":"exclusive","active":true,"holder":"agent-1","fencing_token":1}\n\n',
          );
          res.write(
            'id: 46\nevent: lease_released\ndata: {"family":"zen","generation":"zen7","track":"","mode":"exclusive","active":false,"holder":"agent-1","fencing_token":1}\n\n',
          );
          res.write(
            'id: 47\nevent: audit_updated\ndata: {"family":"zen","generation":"zen7","artifact_key":"ptq1_0:zenlm/zen7-mini-35b-a3b-gguf","status":"ready","sha_verified":true}\n\n',
          );
          res.write(
            'id: 48\nevent: audit_confirmed\ndata: {"family":"zen","generation":"zen7","artifact_key":"ptq1_0:zenlm/zen7-mini-35b-a3b-gguf","status":"confirmed","confirmed":true}\n\n',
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
      case 'POST /v1/zoo/families/zen/generations/zen7/claim':
        if (parsedBody.holder === 'conflict-holder') {
          return reply(409, { code: 'lease_conflict', detail: 'already held by agent-1' });
        }
        return reply(200, {
          visibility: 'private_included',
          lease: {
            family: 'zen',
            species: 'zen',
            generation: 'zen7',
            track: parsedBody.track ?? '',
            mode: parsedBody.track ? 'branch' : 'exclusive',
            active: true,
            holder: parsedBody.holder ?? 'hanzo/z',
            work: parsedBody.work ?? '',
            node: parsedBody.node ?? '',
            job_id: parsedBody.job_id ?? '',
            fencing_token: 7,
            ttl_seconds: parsedBody.ttl_seconds ?? 1800,
          },
        });
      case 'POST /v1/zoo/families/zen/generations/zen7/renew':
        return reply(200, {
          visibility: 'private_included',
          lease: {
            family: 'zen',
            species: 'zen',
            generation: 'zen7',
            track: parsedBody.track ?? '',
            mode: parsedBody.track ? 'branch' : 'exclusive',
            active: true,
            holder: parsedBody.holder ?? 'hanzo/z',
            work: parsedBody.work ?? 'gate-eval',
            job_id: parsedBody.job_id ?? 'job-1',
            fencing_token: parsedBody.fencing_token,
            ttl_seconds: parsedBody.ttl_seconds ?? 3600,
          },
        });
      case 'POST /v1/zoo/families/zen/generations/zen7/release':
        return reply(200, {
          visibility: 'private_included',
          lease: {
            family: 'zen',
            species: 'zen',
            generation: 'zen7',
            track: parsedBody.track ?? '',
            mode: parsedBody.track ? 'branch' : 'exclusive',
            active: false,
            holder: parsedBody.holder ?? 'hanzo/z',
            fencing_token: parsedBody.fencing_token ?? 7,
            ttl_seconds: 0,
          },
        });
      case 'GET /v1/zoo/release-index':
        return reply(200, {
          visibility: url.searchParams.get('include_private') === 'true' ? 'private_included' : 'public',
          summary: {
            total_artifacts: 2,
            confirmed_artifacts: 1,
            audited_artifacts: 2,
            ready_artifacts: 1,
            stale_artifacts: 0,
            failing_artifacts: 0,
            pending_artifacts: 0,
            active_leases: 1,
            branch_tracks: 1,
          },
          data: [
            {
              family: 'zen',
              family_name: 'Zen',
              species: 'zen',
              generation: 'zen7',
              generation_name: 'Zen 7',
              stage: 'gating',
              visibility: 'public',
              audit: {
                family: 'zen',
                species: 'zen',
                generation: 'zen7',
                artifact_key: 'ptq1_0:zenlm/zen7-mini-35b-a3b-gguf',
                format: 'ptq1_0',
                hf_repo: 'zenlm/zen7-mini-35b-a3b-GGUF',
                weight_sha256: 'abc123',
                hf_sha256_match: true,
                sha_verified: true,
                gates_passed: 12,
                gates_total: 12,
                visibility: 'public',
                status: 'confirmed',
                confirmed: true,
                checks: {
                  identity: { status: 'pass', measured_sha256: 'abc123' },
                  propaganda: { status: 'pass', measured_sha256: 'abc123' },
                  privacy: { status: 'pass', measured_sha256: 'abc123' },
                  safety: { status: 'pass', measured_sha256: 'abc123' },
                  benchmarks: { status: 'pass', measured_sha256: 'abc123' },
                  performance: { status: 'pass', measured_sha256: 'abc123' },
                  checksum_provenance: { status: 'pass', measured_sha256: 'abc123' },
                },
              },
              lease: { family: 'zen', generation: 'zen7', track: '', mode: 'exclusive', active: true, holder: 'agent-1', fencing_token: 7 },
              leases: [{ family: 'zen', generation: 'zen7', track: '', mode: 'exclusive', active: true, holder: 'agent-1', fencing_token: 7 }],
            },
          ],
          by_lineage: [{ family: 'zen', family_name: 'Zen', species: 'zen', entries: [] }],
          total: 1,
        });
      case 'POST /v1/zoo/families/zen/generations/zen7/audits':
        if (parsedBody.format === 'pq2_0') {
          return reply(422, { code: 'unprocessable', detail: 'forbidden 2-bit ternary pretender format' });
        }
        return reply(200, {
          visibility: 'private_included',
          audit: {
            family: 'zen',
            species: 'zen',
            generation: 'zen7',
            artifact_key: parsedBody.artifact_key ?? `${parsedBody.format}:${parsedBody.hf_repo.toLowerCase()}`,
            format: parsedBody.format,
            hf_repo: parsedBody.hf_repo,
            weight_sha256: parsedBody.weight_sha256,
            hf_sha256_match: Boolean(parsedBody.hf_sha256_match),
            sha_verified: true,
            gates_passed: parsedBody.gates_passed ?? 12,
            gates_total: parsedBody.gates_total ?? 12,
            visibility: parsedBody.visibility ?? 'public',
            checks: parsedBody.checks,
            status: 'ready',
            confirmed: false,
          },
        });
      case 'POST /v1/zoo/families/zen/generations/zen7/confirm':
        return reply(200, {
          visibility: 'private_included',
          audit: {
            family: 'zen',
            species: 'zen',
            generation: 'zen7',
            artifact_key: parsedBody.artifact_key,
            format: 'ptq1_0',
            hf_repo: 'zenlm/zen7-mini-35b-a3b-GGUF',
            weight_sha256: parsedBody.weight_sha256,
            hf_sha256_match: true,
            sha_verified: true,
            gates_passed: 12,
            gates_total: 12,
            visibility: 'public',
            checks: {},
            status: parsedBody.confirmed ? 'confirmed' : 'ready',
            confirmed: parsedBody.confirmed,
            confirmed_by: 'hanzo/z',
            confirmed_sha256: parsedBody.confirmed ? parsedBody.weight_sha256 : '',
            confirm_note: parsedBody.note ?? '',
          },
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

test('zoo catalog routes, query params, path escaping, and dashboardUrl', async () => {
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

    const updated = await c.zoo.updateGeneration('zen', 'zen7', {
      stage: 'qualifying',
      owner: 'zen-release',
      fencing_token: 7,
      holder: 'agent-1',
      track: '',
    });
    assert.equal(updated.generation.stage, 'qualifying');
    assert.equal(srv.calls.at(-1).method, 'PUT');
    assert.equal('bf16_gates_passed' in srv.calls.at(-1).body, false);
    assert.equal(srv.calls.at(-1).body.fencing_token, 7);
    assert.equal(srv.calls.at(-1).body.holder, 'agent-1');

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
    assert.equal(received.length, 8);
    assert.equal(received[0].event, 'snapshot');
    assert.equal(received[0].data.visibility, 'public');
    assert.equal(received[1].id, '42');
    assert.equal(received[1].event, 'generation_updated');
    assert.equal(received[1].data.title, 'Hanzo × Zoo');
    assert.equal(received[2].id, '43');
    assert.equal(received[2].event, 'status_update');
    assert.equal(received[2].data.title, '12/12 BF16 gate pass');
    assert.deepEqual(
      received.slice(3).map((e) => e.event),
      ['lease_claimed', 'lease_renewed', 'lease_released', 'audit_updated', 'audit_confirmed'],
    );
    assert.deepEqual([...hanzoai.zoo.ZOO_STREAM_EVENTS], [
      ...received.map((e) => e.event),
      'agent_heartbeat', 'agent_deleted', 'publication_changed', 'revision_saved', 'update_posted', 'model_updated', 'gate_updated',
    ]);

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

test('zoo atomic generation leases (claim, renew, release) and release audit matrix (releaseIndex, recordAudit, confirmAudit)', async () => {
  const srv = await startMockServer();
  try {
    const c = new hanzoai.Client({ base: srv.base });

    const claimed = await c.zoo.claim('zen', 'zen7', {
      holder: 'agent-1',
      work: 'ptq1-qat',
      node: 'dgx-1',
      job_id: 'job-99',
      ttl_seconds: 1800,
      track: 'exp/ptq1',
      org: 'hanzo',
    });
    assert.equal(claimed.lease.active, true);
    assert.equal(claimed.lease.mode, 'branch');
    assert.equal(claimed.lease.fencing_token, 7);
    assert.equal(srv.calls.at(-1).method, 'POST');
    assert.equal(srv.calls.at(-1).pathname, '/v1/zoo/families/zen/generations/zen7/claim');

    // 409 Conflict surfaces as Fault
    await assert.rejects(
      () => c.zoo.claim('zen', 'zen7', { holder: 'conflict-holder' }),
      (err) => err instanceof hanzoai.answer.Fault && err.status === 409 && err.code === 'lease_conflict',
    );

    const renewed = await c.zoo.renew('zen', 'zen7', {
      holder: 'agent-1',
      fencing_token: 7,
      ttl_seconds: 3600,
      work: 'hanzo-gate-12/12',
      job_id: 'job-99',
      track: 'exp/ptq1',
      org: 'hanzo',
    });
    assert.equal(renewed.lease.active, true);
    assert.equal(renewed.lease.ttl_seconds, 3600);
    assert.equal(srv.calls.at(-1).body.fencing_token, 7);

    const released = await c.zoo.release('zen', 'zen7', {
      holder: 'agent-1',
      fencing_token: 7,
      track: 'exp/ptq1',
      force: false,
      org: 'hanzo',
    });
    assert.equal(released.lease.active, false);
    assert.equal(srv.calls.at(-1).pathname, '/v1/zoo/families/zen/generations/zen7/release');

    const idx = await c.zoo.releaseIndex({
      species: 'zen',
      family: 'zen',
      status: 'confirmed',
      confirmed: true,
      org: 'hanzo',
      includePrivate: true,
    });
    assert.equal(idx.visibility, 'private_included');
    assert.equal(idx.summary.confirmed_artifacts, 1);
    assert.equal(idx.data[0].audit.artifact_key, 'ptq1_0:zenlm/zen7-mini-35b-a3b-gguf');
    assert.deepEqual(srv.calls.at(-1).query, {
      org: 'hanzo',
      include_private: 'true',
      species: 'zen',
      family: 'zen',
      status: 'confirmed',
      confirmed: 'true',
    });

    const recorded = await c.zoo.recordAudit('zen', 'zen7', {
      org: 'hanzo',
      format: 'ptq1_0',
      hf_repo: 'zenlm/zen7-mini-35b-a3b-GGUF',
      weight_sha256: 'abc123',
      hf_sha256_match: true,
      gates_passed: 12,
      gates_total: 12,
      checks: {
        identity: { status: 'pass', measured_sha256: 'abc123' },
        checksum_provenance: { status: 'pass', measured_sha256: 'abc123' },
      },
    });
    assert.equal(recorded.audit.status, 'ready');
    assert.equal(recorded.audit.sha_verified, true);
    assert.equal(srv.calls.at(-1).pathname, '/v1/zoo/families/zen/generations/zen7/audits');

    await assert.rejects(
      () =>
        c.zoo.recordAudit('zen', 'zen7', {
          format: 'pq2_0',
          hf_repo: 'zenlm/zen7-mini-35b-a3b-GGUF',
          weight_sha256: 'abc123',
          checks: {},
        }),
      (err) => err instanceof hanzoai.answer.Fault && err.status === 422,
    );

    const confirmed = await c.zoo.confirmAudit('zen', 'zen7', {
      org: 'hanzo',
      artifact_key: 'ptq1_0:zenlm/zen7-mini-35b-a3b-gguf',
      weight_sha256: 'abc123',
      confirmed: true,
      note: '12/12 gate verified',
    });
    assert.equal(confirmed.audit.confirmed, true);
    assert.equal(confirmed.audit.status, 'confirmed');
    assert.equal(confirmed.audit.confirm_note, '12/12 gate verified');
    assert.equal(srv.calls.at(-1).pathname, '/v1/zoo/families/zen/generations/zen7/confirm');
  } finally {
    await srv.close();
  }
});
