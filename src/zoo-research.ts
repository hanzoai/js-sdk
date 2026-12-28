// Hanzo Zoo catalog, evidence and private research types.
import type { JobLink } from './zoo-fleet';
import type { BenchmarkScore, MemoryBankRef, RunRef, ZooModel } from './zoo-types';

/** The backend defines gate identity, order and mandatory checks. */
export interface ZooGateSpec {
  version: string;
  receipt_key: string;
  required: boolean;
  id: string;
  name: string;
  description: string;
}

export interface ZooGateResult {
  gate: string;
  name: string;
  description?: string;
  status: string;
  verified: boolean;
  run_id?: string;
  binding_sha256?: string;
  report_sha256?: string;
  provenance_sha256?: string;
  score?: number;
  receipt_ref?: string;
  detail?: string;
  updated_at?: string;
}

/** Certification belongs to this precise artifact and runtime revision. */
export interface ZooModelFormat {
  format: string;
  label: string;
  role: string;
  required_for_cert: boolean;
  hf_repo?: string;
  checkpoint_sha256?: string;
  artifact_revision?: string;
  config_sha256?: string;
  tokenizer_sha256?: string;
  runtime_sha256?: string;
  parent_checkpoint_sha256?: string;
  gate_version?: string;
  gate_binary?: string;
  hardware_class?: string;
  gates_passed: number;
  gates_total: number;
  certified: boolean;
  gates: ZooGateResult[];
  updated_at?: string;
}

export interface ZooGatesSummary {
  subject_digest?: string;
  publication_allowed: boolean;
  master_passed: number;
  master_total: number;
  quant_passed: number;
  quant_total: number;
  formats_certified: number;
  formats_total: number;
  paired_certified: boolean;
}

export interface ZooModelProvenance {
  foundation?: string;
  license?: string;
  hf_repos?: string[];
  gate_policy: string;
  hardware_class?: string;
  shared_weights?: boolean;
  shared_base_slug?: string;
}

export interface ZooGenerationSummary {
  id: string;
  name: string;
  kind: string;
  generation?: number;
  visibility: string;
  status: string;
  availability: string;
  description?: string;
  models_total: number;
  models_certified: number;
  formats_total: number;
  formats_passed: number;
  gates_passed: number;
  gates_total: number;
  open_blockers: number;
  blockers?: string[];
  eta?: string;
}

export interface ZooGenerationsOut {
  visibility: string;
  core: ZooGenerationSummary[];
  specialists: ZooGenerationSummary[];
  total: number;
}

export interface ZooUpdateEntry {
  id: string;
  family?: string;
  model_slug?: string;
  kind: string;
  title: string;
  message: string;
  actor: string;
  receipt_ref?: string;
  visibility: string;
  created_at: string;
}

export interface ZooGenerationDetailOut {
  visibility: string;
  generation: ZooGenerationSummary;
  models: ZooModel[];
  updates?: ZooUpdateEntry[];
}

export interface ZooKPIs {
  core_models_total: number;
  core_generations: number;
  dual_format_certified: number;
  specialist_models_total: number;
  specialist_families: number;
  global_species_total: number;
  open_blockers: number;
  active_jobs: number;
  observed_science_models: number;
  recent_updates_count: number;
}

export interface ZooGPUSummary {
  status: string;
  active_jobs: number;
  queued_jobs: number;
  hardware_classes: string[];
}

export interface ZooRealtimeSubjects {
  public: string;
  private: string;
}

/** Native ZAP metadata. Use stream() for application events. */
export interface ZooRealtime {
  protocol: string;
  endpoint: string;
  ws_endpoint: string;
  subjects: ZooRealtimeSubjects;
}

/** GET /v1/zoo. Use gate_specs when rendering a certification matrix. */
export interface ZooHomeOut {
  realtime?: ZooRealtime;
  visibility: string;
  generated_at: string;
  dashboard_url: string;
  stream_url: string;
  gate_policy: string;
  gate_specs: ZooGateSpec[];
  kpis: ZooKPIs;
  generations: ZooGenerationSummary[];
  specialists: ZooGenerationSummary[];
  recent_updates: ZooUpdateEntry[];
  gpu: ZooGPUSummary;
}

export type ZooWorkflowStatus =
  | 'draft' | 'design' | 'planning' | 'training' | 'evaluating' | 'evaluation' | 'qualifying'
  | 'blocked' | 'failed' | 'held' | 'hold' | 'private' | 'private_research'
  | 'withdrawn' | 'superseded' | 'archived';

export interface ZooUpdatePostIn {
  action?: 'approve' | 'revoke' | 'export' | 'withdraw';
  subject_id?: string;
  subject_digest?: string;
  family?: string;
  model_slug?: string;
  kind?: string;
  title?: string;
  message?: string;
  receipt_ref?: string;
  visibility?: 'private';
}

/** Omitted fields remain unchanged. Empty blockers clears the current list. */
export interface ZooStatusUpdateIn {
  job_link?: JobLink;
  status?: ZooWorkflowStatus;
  owner?: string;
  eta?: string;
  blockers?: string[];
  active_job_id?: string;
  hardware_class?: string;
  notes?: string;
  summary?: string;
}

export interface ZooGatePatch {
  gate: string;
  status: 'pass' | 'reported' | 'fail' | 'running' | 'blocked' | 'pending';
  score?: number;
  receipt_ref?: string;
  detail?: string;
}

/** A scoped observation. Only verified Science receipts can support a pass. */
export interface ZooGateUpdateIn {
  format: string;
  label?: string;
  role?: 'master' | 'quantized' | 'specialist';
  gate_binary?: string;
  checkpoint_sha256?: string;
  artifact_revision?: string;
  config_sha256?: string;
  tokenizer_sha256?: string;
  runtime_sha256?: string;
  parent_checkpoint_sha256?: string;
  gate_version?: string;
  hardware_class?: string;
  hf_repo?: string;
  gates: ZooGatePatch[];
  note?: string;
}

export interface ZooGovernanceContract {
  chain_id: number;
  dao_safe?: string;
  network_params?: string;
  vote_url: string;
  proposals_url?: string;
}

export interface ZooVoteURLs {
  zoo: string;
  hanzo: string;
  lux: string;
}

export interface ZooBaseModelRef {
  id: string;
  name: string;
  architecture?: string;
  status: string;
  license?: string;
  parameter_count: number | null;
  active_parameter_count: number | null;
  parameter_label?: string;
  specimen_endpoint: string;
}

export interface ZooFamilyGovernance {
  dao_safe?: string;
  network_params?: string;
  vote_url: string;
  chain_id: number;
  proposals_endpoint: string;
  specs: string[];
  zoo_dao?: ZooGovernanceContract;
  hanzo_governor?: ZooGovernanceContract;
}

export interface ZooEvolutionSummary {
  finetune: number;
  adapter: number;
  merge: number;
  quantized: number;
  verified_runs: number;
}

export interface ZooSpecimenWeights {
  artifact_sha256?: string;
  content_sha256?: string;
  format?: string;
  precision?: string;
  size_bytes?: number;
  uri?: string;
}

export interface ZooSpecimenParent {
  parent_id: string;
  kind: string;
  relation: string;
}

export interface ZooLineagePolicy {
  license_compatible: boolean;
  decontamination_status: string;
  derivation_allowed: boolean;
}

export interface ZooSpecimenGovernance {
  dao_safe?: string;
  network_params?: string;
  vote_url: string;
  chain_id: number;
  proposals_endpoint: string;
  poai_anchor?: string;
  zoo_dao?: ZooGovernanceContract;
  hanzo_governor?: ZooGovernanceContract;
}

export interface ZooSpecimenOut {
  id: string;
  name: string;
  family: string;
  family_id: string;
  architecture?: string;
  status: string;
  license?: string;
  parameter_count: number | null;
  active_parameter_count: number | null;
  parameter_label?: string;
  weights: ZooSpecimenWeights;
  dataset_tags: string[];
  parents: ZooSpecimenParent[];
  derivation_relation: string;
  lineage_policy: ZooLineagePolicy;
  governance: ZooSpecimenGovernance;
  benchmarks: Record<string, BenchmarkScore>;
  recent_runs: RunRef[];
  shared_memory_banks?: MemoryBankRef[];
  visibility: string;
}

export interface ZooLineageEdge {
  from: string;
  to: string;
  relation: string;
  kind: string;
}

export interface ZooAncestorNode {
  id: string;
  name: string;
  kind: string;
  relation: string;
  depth: number;
  direct_parent_of: string[];
  license?: string;
  parameter_count: number | null;
  dataset_tags: string[];
  artifact_sha256?: string;
}

export interface ZooLineageSummary {
  transitive_licenses: string[];
  license_compatible: boolean;
  decontamination_status: string;
  cycle_detected: boolean;
  total_ancestors: number;
}

export interface ZooAncestorsOut {
  specimen_id: string;
  visibility: string;
  ancestors: ZooAncestorNode[];
  edges: ZooLineageEdge[];
  root_base_models: string[];
  pretraining_corpora: string[];
  merged_parents: string[];
  max_depth: number;
  lineage_summary: ZooLineageSummary;
}

export interface ZooDescendantNode {
  id: string;
  name: string;
  family: string;
  relation: string;
  depth: number;
  parent_id: string;
  license?: string;
  parameter_count: number | null;
  weights: ZooSpecimenWeights;
  dataset_tags: string[];
}

export interface ZooRelationCounts {
  finetune: number;
  adapter: number;
  merge: number;
  quantized: number;
}

export interface ZooDescendantsOut {
  specimen_id: string;
  relation_filter?: string;
  visibility: string;
  descendants: ZooDescendantNode[];
  edges: ZooLineageEdge[];
  counts_by_relation: ZooRelationCounts;
  total: number;
}

export interface Activity {
  running: number;
  queued: number;
  stalled: number;
  unknown: number;
  unassigned?: number;
}

export interface EvidenceCounts {
  runs: number;
  complete: number;
  incomplete: number;
  provenance: number;
  qualified: number;
}

/** A missing source is distinct from a successful read returning zero records. */
export interface SourceReport {
  claims?: string;
  scope?: string;
  fleet?: string;
  network?: string;
  references?: string;
  registry?: string;
  project?: string;
  queue?: string;
  catalog?: string;
  research: string;
  releases?: string;
  release_check?: string;
}

export interface DashboardFamily {
  activity?: Activity;
  family: string;
  focus: string;
  documentation?: string;
  models: number;
  repositories: number;
  listed: number;
  with_weights: number;
  with_runs: number;
  evidence: EvidenceCounts;
  last_updated?: string;
}

export interface ProjectModel {
  model: string;
  family: string;
  phase: string;
  digest: string;
  recorded: string;
  revisions: number;
}

export interface DashboardOut {
  gate_specs: ZooGateSpec[];
  project_models?: ProjectModel[];
  activity?: Activity;
  visibility: string;
  as_of: string;
  sources: SourceReport;
  families: DashboardFamily[];
  data: ZooModel[];
  total: number;
  runs_total: number;
  unassigned_runs: number;
}

export interface Recount {
  model: string;
  evaluated_at: string;
  panel_sha256: string;
  protocol_sha256: string;
  artifact_sha256: string;
  items: number;
  families: number;
  passes: number;
  invalid: number;
  timeouts: number;
  abstentions: number;
  points: number;
}

export interface Review {
  repository: string;
  revision: string;
  manifest_files: number;
  indexed_shards: number;
  weight_bytes: number;
  layers: number;
  configured_context: number;
  bits?: number;
  group_size?: number;
  missing_card_links: string[];
  receipt: string;
  receipt_file_sha256: string;
  evaluated_repository: string;
  sei?: Recount;
}

export interface Release {
  review?: Review;
  repository: string;
  revision: string;
  updated: string;
  task?: string;
  license?: string;
  formats: string[];
  weight_files: number;
  adapter_files: number;
  checksum_manifest: boolean;
  evaluation_files: number;
}

/** A private model revision referencing an existing checkpoint or experiment. */
export interface RevisionIn {
  job_link?: JobLink;
  org?: string;
  model: string;
  family: string;
  phase: 'design' | 'training' | 'evaluation' | 'review' | 'archived';
  summary: string;
  parent?: string;
  base_repository?: string;
  base_revision?: string;
  checkpoint_sha256?: string;
  format?: string;
  run_id?: string;
  job_id?: string;
  visibility?: 'private';
}

export interface Revision {
  digest: string;
  card: RevisionIn;
  recorded: string;
}

export interface RevisionsOut {
  data: Revision[];
  total: number;
  page: number;
  pages: number;
}
