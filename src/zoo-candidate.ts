import { Fault } from './answer';
import type { IndexRecord, ScientificAttribution } from './zoo-index';
import type { FamilyDetailOut, GenerationDetailOut, ZooRun } from './zoo-types';

function invalid(): never {
  throw new Fault(502, 'invalid_response', 'Invalid private Science candidate binding', '');
}

function present(s: unknown): s is string {
  return typeof s === 'string' && s.length > 0;
}

function candidate(a: ScientificAttribution | undefined, scope: string): a is ScientificAttribution {
  if (a === undefined) return false;
  if (!a || typeof a !== 'object' || Array.isArray(a) || scope !== 'private_included') invalid();
  if (!('candidate_id' in a)) return false;
  const id = a.candidate_id;
  if (typeof id !== 'string' || id.length !== 71 || !/^sha256:[0-9a-f]{64}$/.test(id) ||
      a.source !== 'run' || !present(a.state) || a.state === 'retracted' || a.historical_import || a.conflict ||
      !present(a.project) || !/^[a-zA-Z0-9][a-zA-Z0-9.+_-]{0,127}$/.test(a.project) || a.project.includes('..')) {
    invalid();
  }
  return true;
}

export function checkRun(run: ZooRun, scope: string): void {
  if (!present(run?.id) || 'candidate_id' in run) invalid();
  candidate(run.attribution, scope);
}

export function checkRecent<T extends FamilyDetailOut | GenerationDetailOut>(page: T, scope: string): T {
  if (page.visibility !== scope || !Array.isArray(page.recent_runs) || 'candidate_id' in page) invalid();
  for (const run of page.recent_runs) checkRun(run, scope);
  return page;
}

// A Science run ID is different from the scheduler execution ID. Match the
// citation to the former and all four assignment fields to the latter.
export function checkCandidate(row: IndexRecord, scope: string, path: string): void {
  if ('candidate_id' in row || (row.job && (typeof row.job !== 'object' || 'candidate_id' in row.job)) ||
      (row.worker && (typeof row.worker !== 'object' || 'candidate_id' in row.worker))) invalid();
  const a = row.attribution;
  if (!candidate(a, scope)) return;
  if (!present(row.run_id) || row.worker) invalid();
  const j = row.job;
  if (['evaluations', 'receipts', 'optimizations', 'benchmarks'].includes(path)) {
    if (row.source !== 'science' || j) invalid();
    return;
  }
  if (path !== 'fleet' || row.source !== 'compute' || row.kind !== 'job' || !j ||
      !Array.isArray(row.cites) || row.cites.length !== 1 || row.cites[0] !== row.run_id ||
      !present(a.namespace) || a.namespace !== j.namespace ||
      !present(a.workflow_id) || a.workflow_id !== j.job_id ||
      !present(a.execution_id) || a.execution_id !== j.run_id ||
      !Number.isSafeInteger(a.attempt) || a.attempt !== j.attempt || j.attempt <= 0 ||
      (a.worker && j.claimed_worker && a.worker !== j.claimed_worker)) invalid();
}
