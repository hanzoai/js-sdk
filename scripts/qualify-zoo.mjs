// Read-only qualification against a running Cloud installation. No IAM identity is sent.
import { createRequire } from 'node:module';
import { strict as assert } from 'node:assert';

const { Client, zoo } = createRequire(import.meta.url)('hanzoai');
const base = process.argv[2] ?? 'https://api.hanzo.ai';
const client = new Client({ base, id: '', secret: '' });

class QualificationError extends Error {}

function check(condition, message) {
  if (!condition) throw new QualificationError(message);
}

function policy(specs) {
  check(Array.isArray(specs) && specs.length > 0, 'missing gate definitions');
  const ids = new Set();
  for (const spec of specs) {
    check(spec.id && spec.name && spec.version && spec.receipt_key, 'incomplete gate definition');
    check(!ids.has(spec.id), 'duplicate gate definition');
    ids.add(spec.id);
  }
  return specs.map(({ id, version, receipt_key, required }) => [id, version, receipt_key, required]);
}

function catalog(response) {
  check(response.visibility === 'public', 'unexpected catalog scope');
  check(response.data.length === response.total && response.total > 0, 'incomplete catalog');
  const ids = new Set();
  for (const model of response.data) {
    check(model.id && !ids.has(model.id), 'missing or duplicated model identity');
    ids.add(model.id);
    if (model.id === 'zen8' || model.family === 'Zen 8' || model.family_slug === 'zen8') {
      const { id, name, family, family_slug, generation, status, visibility, availability, radar,
        benchmarks, evidence, recent_runs, listed, certified, ...other } = model;
      check(id === 'zen8' && name === 'Zen 8' && family === name && family_slug === id && generation === 8 &&
        status === 'private_research' && visibility === 'private' && availability === 'Private research',
        'invalid research marker');
      check(!Object.keys(other).length && !listed && !certified && !recent_runs?.length &&
        !Object.keys(benchmarks).length && Object.values(radar).every((v) => v === null) &&
        Object.values(evidence).every((v) => v === 0), 'restricted evidence in public models');
    }
    check(!model.active_job_id && !model.job_link && !model.publication && !model.blockers?.length && !model.notes,
      'internal model state in public scope');
  }
}

async function qualify() {
  const app = client.zoo;
  check(app instanceof zoo.Zoo, 'wrong Zoo client binding');
  const home = await app.home();
  check(home.visibility === 'public', 'unexpected home scope');
  const overview = await app.overview();
  check(overview.visibility === 'public' && home.stream_url === '/v1/zoo/stream', 'inconsistent Zoo event metadata');
  assert.deepEqual(home.realtime, overview.realtime);
  const rt = home.realtime;
  if (rt !== undefined) {
    check(rt?.protocol === 'zap' && rt.endpoint === '/v1/zap' && rt.ws_endpoint === '/v1/ws' &&
      rt.subjects?.public && rt.subjects.private && rt.subjects.public !== rt.subjects.private,
      'invalid Zoo event channels');
  }
  const definitions = policy(home.gate_specs);
  const families = await app.families();
  check(families.visibility === 'public' && families.total === families.data.length && families.total > 0,
    'incomplete public family index');
  check(families.summary.active_runs === null && families.data.every((f) => f.readiness.active_runs === null),
    'public view must leave managed activity unknown');
  check(families.summary.public_weights === families.data.reduce((n, f) => n + f.readiness.public_weights, 0) &&
    families.summary.certified_dual_12 === families.data.reduce((n, f) => n + f.readiness.certified_models, 0),
    'inconsistent family totals');
  const releases = await app.releaseIndex();
  check(releases.visibility === 'public' && releases.total === releases.data.length &&
    releases.summary.total_artifacts === releases.total && !releases.summary.active_leases &&
    !releases.summary.branch_tracks && !releases.summary.audited_artifacts, 'invalid public release summary');
  const grouped = releases.by_lineage.flatMap((group) => group.entries);
  check(grouped.length === releases.total, 'inconsistent release grouping');
  for (const row of [...releases.data, ...grouped]) {
    const a = row.audit;
    check(row.visibility === 'public' && row.generation !== 'zen8' && !row.lease && !row.leases?.length &&
      a.visibility === 'public' && !a.reported && !a.confirmed && !a.evidence_digest && !a.confirmed_by &&
      !a.updated_by && a.hf_revision, 'invalid public release record');
  }
  const generations = await app.generations();
  check(generations.visibility === 'public', 'unexpected generation scope');
  const core = new Map(generations.core.map((g) => [g.id, g]));
  for (let number = 1; number <= 8; number++) {
    check(core.get('zen' + number)?.generation === number, 'missing core generation');
  }
  const held = core.get('zen8');
  check(held.status === 'private_research' && !held.models_total && !held.blockers?.length, 'invalid private projection');

  const models = await app.models();
  catalog(models);
  const board = await app.portfolio();
  catalog(board);
  check(!board.project_models?.length, 'project revisions in public portfolio');
  assert.deepEqual(policy(board.gate_specs), definitions);
  const model = models.data.find(({ formats }) => formats?.length);
  check(model, 'missing format evidence');
  const evidence = await app.gates(model.id);
  check(evidence.visibility === 'public' && evidence.model.id === model.id, 'gate response identity mismatch');
  assert.deepEqual(policy(evidence.gate_specs), definitions);
  for (const format of evidence.model.formats) {
    check(format.gates.every((g) => !g.receipt_ref && !g.run_id), 'private gate evidence in public scope');
    if (format.certified) {
      for (const gate of home.gate_specs.filter((g) => g.required)) {
        check(format.gates.some((g) => g.gate === gate.id && g.status === 'pass' && g.verified), 'missing gate proof');
      }
    }
  }

  const runs = await app.runs({ limit: 1 });
  check(runs.visibility === 'public' && runs.data.length <= 1 && runs.sources?.research, 'invalid run page');
  check(runs.data.every((r) => !r.attribution && !('candidate_id' in r)), 'private attribution in public runs');
  for (const load of [
    () => app.experiments({ limit: 1 }),
    () => app.evaluations({ limit: 1 }),
    () => app.benchmarks({ limit: 1 }),
    () => app.benchmarks({ view: 'pareto', axis: 'memory', limit: 1 }),
    () => app.releases({ limit: 1 }),
    () => app.receipts({ limit: 1 }),
    () => app.lineage(model.id),
    () => app.artifacts(model.id),
  ]) {
    const page = await load();
    check(page.visibility === 'public' && page.total >= page.data.length, 'incomplete public index');
  }
  for (const load of [
    () => app.publicationEligibility(model.id),
    () => app.fleet(),
    () => app.fleet({ includePrivate: true, history: true }),
    () => app.experiments({ includePrivate: true }),
    () => app.runs({ includePrivate: true }),
    () => app.releaseIndex({ includePrivate: true }),
    () => app.generation('zen', 'zen7', { includePrivate: true, track: 'branch' }),
  ]) {
    await assert.rejects(load, (err) => err.status === 401 || err.status === 403);
  }

  const stream = app.stream({ signal: AbortSignal.timeout(20000) });
  try {
    const frame = await stream.next();
    check(!frame.done && frame.value.event === 'snapshot', 'missing SSE snapshot');
    check(frame.value.data?.visibility === 'public', 'unexpected SSE scope');
  } finally {
    await stream.return();
  }
  const health = await app.health();
  console.log('Zoo public reads and private denials passed', {
    catalog: models.total, portfolio: board.total, gates: definitions.length, runs: runs.total,
    healthy: health.ok,
  });
  check(health.ok && health.subsystem === 'zoo', 'Zoo unhealthy');
}

qualify().catch((error) => {
  console.error('Zoo qualification failed', error instanceof QualificationError ? error.message : error.status ?? error.name);
  process.exitCode = 1;
});
