import type { IndexOpts, IndexOut } from './zoo-index';
import type { GenerationLease } from './zoo-release-types';

/** A declaration from an IAM session. Only the managed queue can identify an assignment. */
export interface AgentReport {
  agent_id: string;
  session_name?: string;
  agent_harness?: string;
  agent_llm?: string;
  /** A personal statement. Omission means unknown. */
  declared_autonomous?: boolean;
  machine_id?: string;
  hardware_class?: string;
  gpu_backend?: string;
  target_model?: string;
  study_id?: string;
  phase?: string;
  step_current?: number;
  step_total?: number;
  last_metric?: string;
  job_id?: string;
  eta?: string;
  ttl_seconds?: number;
}

export type AgentHeartbeatIn = AgentReport & {
  org?: string;
  status?: 'active' | 'completed' | 'failed';
} & ({ target_model: string } | { phase: string });

export interface AgentHeartbeat extends AgentReport {
  source: 'declared';
  actor?: string;
  last_heartbeat_at: string;
  updated_at: string;
  ttl_seconds: number;
  status: string;
}

export interface AgentHeartbeatOut {
  visibility: 'private_included';
  agent: AgentHeartbeat;
}

export interface AgentDeleteOut {
  agent_id: string;
  deleted: boolean;
  status: string;
}

export interface FleetOpts extends IndexOpts {
  includeScientists?: boolean;
  targetModel?: string;
  machineId?: string;
  phase?: string;
}

export type ScientistScope = 'own_reports' | 'project';
export type ScientistSource = 'ready' | 'omitted' | 'unsupported' | 'unavailable';

/** Model and host describe the reporting scientist, independently of any queue entry. */
export interface ScientistDeclaration {
  source: 'declared';
  agent_id: string;
  host: string;
  status: string;
  last_seen: string;
  expires_at: string;
  project: string;
  harness?: string;
  model?: string;
  model_revision?: string;
  study_id?: string;
  autonomous?: boolean;
}

export interface FleetAlert {
  kind: string;
  severity: string;
  agent_id?: string;
  agent_ids?: string[];
  target_model?: string;
  machine_id?: string;
  message: string;
}

/** Summary counts declared sessions. Data and total count managed observations. */
export interface FleetOut extends IndexOut {
  visibility: 'private_included';
  generated_at: string;
  org: string;
  project?: string;
  scientist_source?: ScientistSource;
  scientist_scope?: ScientistScope;
  scientists?: ScientistDeclaration[];
  agents: AgentHeartbeat[];
  alerts: FleetAlert[];
  leases?: GenerationLease[];
  summary: {
    active_agents: number;
    stale_agents: number;
    idle_machines: number;
    active_models: number;
    alerts_count: number;
  };
}

/** Reference a single attempt when associating a revision or status with a job. */
export interface JobLink {
  namespace: string;
  run_id: string;
  attempt: number;
}

export interface ZooPublishClaimIn {
  id?: string;
  label: string;
  value: string;
  track: string;
  methodology: string;
  receipt_ref: string;
}

export interface PublishedClaim extends ZooPublishClaimIn {
  id: string;
  published_at: string;
  published_by?: string;
}

export interface PublicationState {
  subject_digest?: string;
  published_summary?: string;
  published_claims?: PublishedClaim[];
  publish_gate_receipts: boolean;
  updated_at?: string;
}

/** Omit a field to retain it. [] withdraws claims and false hides receipts. */
export interface ZooPublishUpdateIn {
  subject_digest: string;
  published_summary?: string;
  published_claims?: ZooPublishClaimIn[];
  publish_gate_receipts?: boolean;
}
