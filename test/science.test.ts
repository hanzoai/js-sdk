// GET /v1/science/runs/{run_id}: a queued run, and a finished one with lineage.

import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'bun:test';
import { Client } from '../dist/hanzo.js';

const runs: Record<string, unknown> = {
  '/v1/science/runs/run_q': { run_id: 'run_q', state: 'queued', waiting: 'busy' },
  '/v1/science/runs/run_f': {
    run_id: 'run_f',
    state: 'completed',
    exit_code: 0,
    memory_peak_gb: 2.5,
    lineage: { runId: 'run_f', benchmarkIds: ['bench_1'] },
  },
};

test('science.runs.get decodes queued and finished runs', async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(runs[req.url ?? ''] ?? { access_token: 'tok', expires_in: 3600 }));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;
  try {
    const client = new Client({ id: 'cid', secret: 'sec', base, issuer: base });
    const queued = await client.science.runs.get('run_q');
    assert.equal(queued.state, 'queued');
    assert.equal(queued.lineage, undefined);
    const done = await client.science.runs.get('run_f');
    assert.equal(done.exit_code, 0);
    assert.deepEqual(done.lineage?.benchmarkIds, ['bench_1']);
  } finally {
    server.close();
  }
});
