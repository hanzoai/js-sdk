import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { checkRun, checkRecent, checkCandidate } from '../dist/zoo-candidate.js';

const id = 'sha256:' + createHash('sha256').update('zoo-candidate').digest('hex');
const scope = 'private_included';
const attribution = { source: 'run', provenance: 'unknown', project: 'science', state: 'done', candidate_id: id };

test('candidate is bound to a private Science run', () => {
  const run = { id: 'r', attribution };
  checkRun(run, scope);
  assert.throws(() => checkRun(run, 'public'));
  assert.throws(() => checkRecent({ visibility: 'public', recent_runs: [run] }, 'public'));
  assert.throws(() => checkRecent({ visibility: scope, recent_runs: [run] }, 'public'));
  for (const bad of [null, '', id.slice(7), id.toUpperCase(), id.slice(0, -1), id + '\n']) {
    assert.throws(() => checkRun({ ...run, attribution: { ...attribution, candidate_id: bad } }, scope),
      (error) => error.code === 'invalid_response' && !error.message.includes(id));
  }
  for (const bad of [{ source: 'experiment' }, { project: '' }, { historical_import: true },
    { state: 'retracted' }, { conflict: true }]) {
    assert.throws(() => checkRun({ ...run, attribution: { ...attribution, ...bad } }, scope));
  }
});

test('candidate is not ancestry or a job link across different attempts', () => {
  const ledger = { source: 'science', kind: 'evaluation', run_id: 'r', attribution };
  checkCandidate(ledger, scope, 'evaluations');
  assert.throws(() => checkCandidate(ledger, scope, 'models/m/lineage'));
  const job = { namespace: 'gpu', job_id: 'q', run_id: 'e', attempt: 1 };
  const row = {
    source: 'compute', kind: 'job', job, run_id: 'r', cites: ['r'],
    attribution: { ...attribution, namespace: 'gpu', workflow_id: 'q', execution_id: 'e', attempt: 1 },
  };
  checkCandidate(row, scope, 'fleet');
  for (const bad of [{ cites: ['r', 'r'] }, { cites: ['e'] }, { job: { ...job, attempt: 2 } },
    { job: { ...job, run_id: 'r' } }]) {
    assert.throws(() => checkCandidate({ ...row, ...bad }, scope, 'fleet'));
  }
});
