import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkFleet, declared, fleetQuery, heartbeatBody } from '../dist/zoo-scientist.js';

test('private scientist opt-in is independent of managed execution', () => {
  const report = { agent_id: 'session', phase: 'eval' };
  assert.deepEqual(JSON.parse(JSON.stringify(heartbeatBody(report))), report);
  for (const flag of [true, false]) {
    const query = fleetQuery({ includeScientists: flag });
    assert.deepEqual(JSON.parse(JSON.stringify(query)), { include_scientists: flag });
    const message = { ...report, declared_autonomous: flag };
    assert.deepEqual(JSON.parse(JSON.stringify(heartbeatBody(message))), message);
  }
  for (const bad of [{ verified: true }, { autonomous: true }, { declared_autonomous: 'true' }]) {
    assert.throws(() => heartbeatBody({ ...report, ...bad }));
  }
  assert.throws(() => fleetQuery({ includeScientists: 'true' }));
});

test('scientist declarations are private and project-scoped', () => {
  const now = new Date();
  const opts = { includeScientists: true };
  const legacy = {
    org: 'org', generated_at: now.toISOString(), visibility: 'private_included', sources: { research: 'omitted' },
    summary: { active_agents: 0, stale_agents: 0, idle_machines: 0, active_models: 0, alerts_count: 0 },
    total: 0, agents: [], alerts: [], data: [],
  };
  assert.equal(checkFleet(legacy, opts).scientist_source, undefined);
  for (const source of ['ready', 'unavailable', 'unsupported', 'omitted']) {
    const empty = { ...legacy, project: 'lab', scientist_source: source, scientists: [] };
    assert.deepEqual(checkFleet(empty, opts).scientists, []);
    if (source !== 'omitted') assert.throws(() => checkFleet(empty));
  }
  const row = {
    source: 'declared', agent_id: 'session', host: 'controller', project: 'lab', status: 'active',
    last_seen: legacy.generated_at, expires_at: new Date(+now + 60000).toISOString(), autonomous: false,
  };
  const page = { ...legacy, project: 'lab', scientist_source: 'ready', scientists: [row] };
  const out = checkFleet(page, opts);
  assert.equal(out.scientists[0].autonomous, false);
  assert.equal(out.summary.active_agents, 0);
  assert.equal(out.total, 0);
  assert.throws(() => checkFleet(page, { includePrivate: true }));
  assert.throws(() => checkFleet(page, { ...opts, org: 'other' }));
  for (const scientist_scope of ['own_reports', 'project']) {
    assert.equal(checkFleet({ ...page, scientist_scope }, opts).scientist_scope, scientist_scope);
  }
  for (const bad of [{ scientist_scope: 'org' }, { scientist_scope: 'project', scientist_source: 'unavailable', scientists: [] },
    { project: 'other' }, { visibility: 'public' }, { scientist_source: 'omitted' },
    { scientist_source: 'verified' }, { scientists: undefined }]) {
    assert.throws(() => checkFleet({ ...page, ...bad }, opts));
  }
  for (const key of ['source', 'verified', 'target_model', 'worker', 'candidate_id', 'autonomous']) {
    assert.throws(() => checkFleet({ ...page, scientists: [{ ...row, [key]: 'verified' }] }, opts));
  }
  const heartbeat = { agent_id: 'session', source: 'declared', status: 'active',
    last_heartbeat_at: legacy.generated_at, updated_at: legacy.generated_at };
  assert.ok(declared({ ...heartbeat, declared_autonomous: false }));
  assert.ok(!declared({ ...heartbeat, autonomous: true }));
});
