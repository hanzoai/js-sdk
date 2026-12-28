import type { SourceReport } from './zoo-research';
import type { ChainNetworkState, ScopeOpts } from './zoo-types';

/** Use history for fleet activity. Benchmark views accept up to 16 comma-separated models. */
export interface IndexOpts extends ScopeOpts {
  history?: boolean;
  status?: string;
  since?: string;
  model?: string;
  models?: string;
  view?: 'compare' | 'leaderboard' | 'pareto';
  benchmark?: string;
  domain?: string;
  track?: string;
  metric?: string;
  axis?: 'latency' | 'cost' | 'memory' | 'energy' | 'active_parameters';
  limit?: number;
  cursor?: string;
}

/** Science declarations about authorship. A declared worker carries no scheduler authority. */
export interface ScientificAttribution {
  /** Private Science run target only. This carries no lineage or promotion authority. */
  candidate_id?: `sha256:${string}`;
  source: string;
  provenance: string;
  schema?: string;
  project?: string;
  system?: string;
  subject?: string;
  model?: string;
  agent_id?: string;
  agent_model?: string;
  agent_host?: string;
  agent_model_revision?: string;
  agent_harness?: string;
  mcp_client?: string;
  worker?: string;
  namespace?: string;
  workflow_id?: string;
  execution_id?: string;
  attempt?: number;
  recorded_at?: string;
  received_at?: string;
  seq?: number;
  state: string;
  historical_import?: boolean;
  scored?: boolean;
  autonomous?: boolean;
  conflict?: boolean;
}

/** Use claimed_worker for the assigned machine. Target is a request and agent fields are declarations. */
export interface QueueEntry {
  namespace: string;
  job_id: string;
  run_id: string;
  type: string;
  state: string;
  attempt: number;
  started?: string;
  closed?: string;
  heartbeat?: string;
  heartbeat_state: string;
  lease_expiry?: string;
  claimed_worker?: string;
  worker_name?: string;
  worker_observed_at?: string;
  claim?: string;
  target?: string;
  model?: string;
  agent?: string;
  agent_model?: string;
  harness?: string;
  declared_trigger?: string;
  trigger?: string;
  schedule_id?: string;
  not_before?: string;
}

/** Registered capacity. A busy worker alone does not identify the job. */
export interface ActivityWorker {
  task_claim_mode?: string;
  id: string;
  hostname?: string;
  state: string;
  heartbeat?: string;
  version?: string;
  busy: boolean;
  /** Only true confirms that this worker supplied an explicit current busy value. */
  busy_known?: boolean;
  capabilities: string[] | null;
  gpus: string[] | null;
}

/** A single observation. Missing numeric values indicate missing evidence. */
export interface IndexRecord {
  attribution?: ScientificAttribution;
  job?: QueueEntry;
  worker?: ActivityWorker;
  system?: string;
  protocol_sha256?: string;
  panel_sha256?: string;
  release_status?: string;
  assessed_at?: string;
  id: string;
  kind: string;
  source: string;
  status?: string;
  title?: string;
  model?: string;
  family?: string;
  revision?: string;
  repository?: string;
  license?: string;
  format?: string;
  checkpoint_sha256?: string;
  digest?: string;
  parent?: string;
  relation?: string;
  cites?: string[];
  recorded?: string;
  run_id?: string;
  receipt_sha256?: string;
  benchmark?: string;
  split?: string;
  domain?: string;
  track?: string;
  cohort?: string;
  metric?: string;
  unit?: string;
  direction?: string;
  value?: number;
  lo?: number;
  hi?: number;
  n?: number;
  of?: number;
  latency_ms?: number;
  cost_usd?: number;
  memory_bytes?: number;
  active_parameters?: number;
  energy_j?: number;
  rank?: number;
  frontier?: boolean;
  chain?: ChainNetworkState;
}

/** Check sources and history_truncated before interpreting an empty page. */
export interface IndexOut {
  observed_at?: string;
  history_truncated?: boolean;
  visibility: string;
  sources: SourceReport;
  data: IndexRecord[];
  total: number;
  next_cursor?: string;
}
