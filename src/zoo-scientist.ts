import { Fault, type Query } from './answer';
import type { AgentHeartbeat, AgentHeartbeatIn, FleetOpts, FleetOut, ScientistDeclaration } from './zoo-fleet';

export function declared(a: AgentHeartbeat): boolean {
  return !!(a?.source === 'declared' && !('candidate_id' in a) && !('attribution' in a) &&
    !('verified' in a) && !('autonomous' in a) &&
    (a.declared_autonomous === undefined || typeof a.declared_autonomous === 'boolean') &&
    a.agent_id && a.last_heartbeat_at && a.updated_at && a.status);
}

export function heartbeatBody(body: AgentHeartbeatIn): AgentHeartbeatIn {
  if ('autonomous' in body || 'verified' in body ||
      (body.declared_autonomous !== undefined && typeof body.declared_autonomous !== 'boolean')) {
    throw new TypeError('Expected a boolean declared_autonomous for a private session declaration');
  }
  const {
    agent_id, org, agent_llm, agent_harness, session_name, machine_id, hardware_class, gpu_backend,
    target_model, study_id, phase, step_current, step_total, last_metric, job_id, eta, status, ttl_seconds,
    declared_autonomous,
  } = body;
  if (!target_model?.trim() && !phase?.trim()) throw new TypeError('Supply a target model or phase');
  return {
    agent_id, org, agent_llm, agent_harness, session_name, machine_id, hardware_class, gpu_backend,
    target_model, study_id, phase, step_current, step_total, last_metric, job_id, eta, status, ttl_seconds,
    declared_autonomous,
  } as AgentHeartbeatIn;
}

export function fleetQuery(opts?: FleetOpts): Query {
  if (opts?.includeScientists !== undefined && typeof opts.includeScientists !== 'boolean') {
    throw new TypeError('Expected a boolean includeScientists');
  }
  return {
    target_model: opts?.targetModel,
    machine_id: opts?.machineId,
    phase: opts?.phase,
    include_scientists: opts?.includeScientists,
  };
}

const required = ['agent_id', 'host', 'status', 'last_seen', 'expires_at', 'project'] as const;
const optional = ['harness', 'model', 'model_revision', 'study_id'] as const;
const fields = new Set<string>(['source', 'autonomous', ...required, ...optional]);

function scoped(row: ScientistDeclaration, project?: string): boolean {
  return row?.source === 'declared' && row.project === project &&
    Object.keys(row).every(key => fields.has(key)) &&
    required.every(key => typeof row[key] === 'string' && row[key].length > 0) &&
    optional.every(key => row[key] === undefined || typeof row[key] === 'string') &&
    (row.autonomous === undefined || typeof row.autonomous === 'boolean');
}

export function checkFleet(page: FleetOut, opts?: FleetOpts): FleetOut {
  const source = page.scientist_source;
  const rows = page.scientists;
  if (page.visibility !== 'private_included' || opts?.includePrivate === false || !page.org ||
      (opts?.org && page.org !== opts.org) || !page.generated_at || !page.summary ||
      !Array.isArray(page.agents) || !Array.isArray(page.alerts) || !page.agents.every(declared) ||
      (!opts?.includePrivate && page.total !== 0) ||
      (page.project !== undefined && (typeof page.project !== 'string' || !page.project)) ||
      (page.scientist_scope !== undefined && (source !== 'ready' ||
        (page.scientist_scope !== 'own_reports' && page.scientist_scope !== 'project'))) ||
      (source === undefined) !== (rows === undefined) ||
      (source !== undefined && (!page.project || !Array.isArray(rows) ||
        !['ready', 'omitted', 'unsupported', 'unavailable'].includes(source) ||
        (source !== 'omitted' && opts?.includeScientists !== true) ||
        rows.some(row => source !== 'ready' || !scoped(row, page.project))))) {
    throw new Fault(502, 'invalid_response', 'Unexpected Zoo fleet projection', '');
  }
  return page;
}
