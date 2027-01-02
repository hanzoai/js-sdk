// canonical-parity — strictly typed unit + mock HTTP tests for /v1/post, /v1/plugins,
// /v1/sync, /v1/autopilot, /v1/gpus, and /v1/research/dispatch.

import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'bun:test';
import { Client, plugins } from '../dist/hanzo.js';

interface RecordedCall {
  method: string;
  pathname: string;
  query: Record<string, string>;
  body: unknown;
}

function startMockServer(): {
  server: http.Server;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(Buffer.from(c));
    const raw = Buffer.concat(chunks).toString('utf8');
    let body: unknown = undefined;
    if (raw) {
      try {
        body = JSON.parse(raw);
      } catch {
        body = raw;
      }
    }

    calls.push({
      method: req.method ?? 'GET',
      pathname: url.pathname,
      query: Object.fromEntries(url.searchParams.entries()),
      body,
    });

    const send = (status: number, payload: unknown): void => {
      res.writeHead(status, {
        'content-type': 'application/json',
        'x-request-id': 'req-js-parity',
      });
      res.end(payload === undefined ? '' : JSON.stringify(payload));
    };

    if (url.pathname === '/v1/iam/oauth/token') {
      return send(200, { access_token: 'tok-js-parity', expires_in: 3600 });
    }

    const routes: Record<string, [number, unknown]> = {
      'GET /v1/post': [200, { data: [{ id: 'pst_1', content: 'hi', channel: 'x', status: 'draft', scheduleAt: 0, media: [] }] }],
      'POST /v1/post': [201, { id: 'pst_2', content: 'hi', channel: 'x', status: 'scheduled', scheduleAt: 0, media: [] }],
      'GET /v1/post/channels': [200, { data: [{ id: 'ch_1', provider: 'x' }] }],
      'PATCH /v1/post/pst_1': [200, { id: 'pst_1', content: 'updated', channel: 'x', status: 'draft', scheduleAt: 0, media: [] }],
      'POST /v1/post/pst_1/publish': [200, { id: 'pst_1', content: 'updated', channel: 'x', status: 'published', scheduleAt: 0, media: [] }],
      'GET /v1/post/pst_1/analytics': [200, { id: 'pst_1', impressions: 99 }],
      'DELETE /v1/post/pst_1': [200, { deleted: true }],
      'GET /v1/plugins': [200, { data: [{ id: 'plg_1', org: 'hanzo', name: 'Docs', kind: 'mcp', enabled: true, createdAt: '', updatedAt: '' }], total: 1 }],
      'POST /v1/plugins': [201, { id: 'plg_1', org: 'hanzo', name: 'Docs', kind: 'mcp', enabled: true, createdAt: '', updatedAt: '' }],
      'GET /v1/plugins/plg_1': [200, { id: 'plg_1', org: 'hanzo', name: 'Docs', kind: 'mcp', enabled: true, createdAt: '', updatedAt: '' }],
      'GET /v1/plugins/tools': [200, { tools: [{ name: 'plg_1_search', pluginId: 'plg_1', toolName: 'search', endpoint: 'https://mcp.example.com' }], total: 1 }],
      'POST /v1/plugins/plg_1/discover': [200, { id: 'plg_1', org: 'hanzo', name: 'Docs', kind: 'mcp', enabled: true, tools: [{ name: 'search' }], createdAt: '', updatedAt: '' }],
      'POST /v1/plugins/plg_1/call': [200, { pluginId: 'plg_1', tool: 'search', result: { ok: true } }],
      'DELETE /v1/plugins/plg_1': [204, undefined],
      'GET /v1/sync': [200, { data: [{ id: 'syn_1', kind: 'drive', source: { provider: 'google-drive', locator: 'f1' }, target: { provider: 'hanzo', locator: 'kb' } }] }],
      'GET /v1/sync/syn_1': [200, { id: 'syn_1', kind: 'drive', source: { provider: 'google-drive', locator: 'f1' }, target: { provider: 'hanzo', locator: 'kb' } }],
      'POST /v1/sync': [200, { id: 'syn_1', kind: 'drive', source: { provider: 'google-drive', locator: 'f1' }, target: { provider: 'hanzo', locator: 'kb' } }],
      'PATCH /v1/sync/syn_1': [200, { id: 'syn_1', kind: 'drive', direction: 'pull', source: { provider: 'google-drive', locator: 'f1' }, target: { provider: 'hanzo', locator: 'kb' } }],
      'POST /v1/sync/syn_1/run': [202, { queued: true, id: 'syn_1' }],
      'POST /v1/sync/webhook': [200, { ran: 1, skipped: 0 }],
      'DELETE /v1/sync/syn_1': [204, undefined],
      'POST /v1/autopilot/compile': [200, { name: 'r1', graph: { schema: 'hanzo.flow/v1', nodes: [], edges: [] } }],
      'GET /v1/autopilot/rules': [200, { data: [{ id: 'rul_1', name: 'r1' }] }],
      'POST /v1/autopilot/rules': [201, { id: 'rul_1', name: 'r1' }],
      'GET /v1/autopilot/rules/rul_1': [200, { id: 'rul_1', name: 'r1' }],
      'DELETE /v1/autopilot/rules/rul_1': [204, undefined],
      'GET /v1/autopilot/flows/flw_1/compile': [200, { schema: 'hanzo.flow/v1', nodes: [], edges: [] }],
      'GET /v1/autopilot/flows': [200, { data: [{ id: 'flw_1' }] }],
      'POST /v1/autopilot/flows/flw_1/run': [201, { id: 'run_1' }],
      'GET /v1/autopilot/runs': [200, { data: [{ id: 'run_1' }] }],
      'GET /v1/gpus': [200, { gpus: [{ id: 'dev_1:0', device_id: 'dev_1', index: 0, name: 'NVIDIA GB10', status: 'idle', queued: 0 }] }],
      'GET /v1/gpus/dev_1%3A0': [200, { id: 'dev_1:0', device_id: 'dev_1', index: 0, name: 'NVIDIA GB10', status: 'busy', queued: 1, queue_depth: 1 }],
      'GET /v1/gpus/queue': [
        200,
        {
          queue: [
            {
              id: 'job_1',
              status: 'running',
              gpu: 'dev_1:0',
              worker: 'gpu-worker-1',
              zoo_family: 'zen7',
              lineage_id: 'lin-zen7-v2g',
              experiment_id: 'exp-01',
              progress: { pct: 80, step: 320, total_steps: 400, phase: 'qat' },
            },
          ],
        },
      ],
      'POST /v1/gpus/dev_1%3A0/run': [200, { id: 'job_2', status: 'queued', gpu: 'dev_1:0', zoo_family: 'zen7', lineage_id: 'lin-zen7-v2g' }],
      'DELETE /v1/gpus/queue/job_2': [200, { id: 'job_2', status: 'canceled' }],
      'POST /v1/research/dispatch': [
        200,
        {
          id: 'disp_1',
          scheduler_id: 'sched_1',
          ledger_receipt_id: 'rcpt_1',
          ledger_receipt_sha256: 'abc123',
          status: 'queued',
          zoo_family: 'zen7',
          species: 'zen',
          lineage_id: 'lin-zen7-v2g',
          hypothesis_id: 'hyp_1',
        },
      ],
      'POST /v1/research/dispatch/disp_1/cancel': [200, { id: 'disp_1', status: 'cancelled' }],
    };

    const hit = routes[`${req.method} ${url.pathname}`];
    if (hit) return send(hit[0], hit[1]);
    return send(404, { error: `unhandled ${req.method} ${url.pathname}` });
  });

  return { server, calls };
}

test('canonical post, plugins, sync, autopilot, and gpus parity', async () => {
  const { server, calls } = startMockServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert(addr && typeof addr !== 'string');
  const base = `http://127.0.0.1:${addr.port}`;

  try {
    const c = new Client({ id: 'cid', secret: 'csec', base, issuer: base });

    // /v1/post
    assert.equal((await c.post.list({ status: 'draft' })).data[0]?.id, 'pst_1');
    assert.equal((await c.post.channels()).data?.[0]?.provider, 'x');
    assert.equal((await c.post.create({ content: 'hi', channels: ['x'] })).id, 'pst_2');
    assert.equal((await c.post.update('pst_1', { content: 'updated' })).content, 'updated');
    assert.equal((await c.post.publish('pst_1')).status, 'published');
    assert.equal((await c.post.analytics('pst_1', { days: 7 })).impressions, 99);
    await c.post.delete('pst_1');

    // /v1/plugins
    assert.deepEqual([...plugins.PLUGIN_KINDS], ['native', 'oauth', 'key', 'channel', 'mcp']);
    assert.equal((await c.plugins.list({ kind: 'mcp', refresh: true })).total, 1);
    assert.equal((await c.plugins.create({ name: 'Docs', kind: 'mcp', endpoint: 'https://mcp.example.com', discover: true })).id, 'plg_1');
    assert.equal((await c.plugins.get('plg_1', { refresh: true })).kind, 'mcp');
    assert.equal((await c.plugins.tools({ refresh: true })).total, 1);
    assert.equal((await c.plugins.discover('plg_1')).tools?.[0]?.name, 'search');
    assert.equal(((await c.plugins.callTool('plg_1', 'search', { q: 'zen7' })).result as { ok: boolean }).ok, true);
    await c.plugins.delete('plg_1');

    // /v1/sync
    assert.equal((await c.sync.list({ refresh: true })).data[0]?.id, 'syn_1');
    assert.equal((await c.sync.get('syn_1', { refresh: true })).kind, 'drive');
    assert.equal((await c.sync.create({ kind: 'drive', source: { provider: 'google-drive', locator: 'f1' }, run: true })).id, 'syn_1');
    assert.equal((await c.sync.update('syn_1', { direction: 'pull' })).direction, 'pull');
    assert.equal((await c.sync.run('syn_1')).queued, true);
    assert.equal((await c.sync.webhook({ kind: 'drive', provider: 'google-drive', sourceEventId: 'ev_1' })).ran, 1);
    await c.sync.delete('syn_1');

    // /v1/autopilot
    assert.equal((await c.autopilot.compile({ name: 'r1', if: {}, then: [] })).graph.schema, 'hanzo.flow/v1');
    assert.equal((await c.autopilot.createRule({ name: 'r1', if: {}, then: [] })).id, 'rul_1');
    assert.equal((await c.autopilot.listRules()).data[0]?.id, 'rul_1');
    assert.equal((await c.autopilot.getRule('rul_1')).id, 'rul_1');
    await c.autopilot.deleteRule('rul_1');
    assert.equal((await c.autopilot.compileFlow('flw_1')).schema, 'hanzo.flow/v1');
    assert.equal((await c.autopilot.listFlows()).data[0]?.id, 'flw_1');
    assert.equal((await c.autopilot.runFlow('flw_1')).id, 'run_1');
    assert.equal((await c.autopilot.listRuns()).data[0]?.id, 'run_1');

    // /v1/gpus + Zoo/Science lineage & progress + /v1/research/dispatch
    assert.equal((await c.gpus.list({ backend: 'cuda', idle: true })).gpus[0]?.id, 'dev_1:0');
    assert.equal((await c.gpus.get('dev_1:0')).queue_depth, 1);
    const jobs = await c.gpus.queue({ zoo_family: 'Zen7', lineage_id: 'lin-zen7-v2g' });
    assert.equal(jobs[0]?.zoo_family, 'zen7');
    assert.equal(jobs[0]?.lineage_id, 'lin-zen7-v2g');
    assert.equal(jobs[0]?.progress?.pct, 80);
    assert.equal(jobs[0]?.progress?.step, 320);
    assert.equal(jobs[0]?.progress?.total_steps, 400);
    assert.equal(jobs[0]?.progress?.phase, 'qat');

    const submitted = await c.gpus.run({
      gpu: 'dev_1:0',
      command: ['hanzo-engine', 'distill'],
      zoo_family: 'Zen7',
      lineage_id: 'lin-zen7-v2g',
    });
    assert.equal(submitted.id, 'job_2');
    await c.gpus.cancel('job_2');

    const rcpt = await c.gpus.dispatchResearch({
      kind: 'bench',
      repo: 'hanzoai/cli',
      command: 'cargo test',
      zoo_family: 'Zen7',
      species: 'Zen',
      lineage_id: 'lin-zen7-v2g',
      hypothesis_id: 'hyp_1',
    });
    assert.equal(rcpt.id, 'disp_1');
    assert.equal(rcpt.zoo_family, 'zen7');
    assert.equal(rcpt.lineage_id, 'lin-zen7-v2g');
    await c.gpus.cancelResearch('disp_1', 'done');

    const syncList = calls.find((x) => x.method === 'GET' && x.pathname === '/v1/sync');
    assert.equal(syncList?.query.refresh, 'true');
    const gpuQueue = calls.find((x) => x.method === 'GET' && x.pathname === '/v1/gpus/queue');
    assert.equal(gpuQueue?.query.zoo_family, 'zen7');
    assert.equal(gpuQueue?.query.lineage_id, 'lin-zen7-v2g');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
