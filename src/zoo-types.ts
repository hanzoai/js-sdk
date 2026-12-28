// Request and response types for Hanzo Zoo.
import type {
  ZooWorkflowStatus,
  Activity,
  EvidenceCounts,
  Release,
  SourceReport,
  ZooBaseModelRef,
  ZooEvolutionSummary,
  ZooFamilyGovernance,
  ZooGateSpec,
  ZooGatesSummary,
  ZooGovernanceContract,
  ZooModelFormat,
  ZooModelProvenance,
  ZooRealtime,
  ZooRealtimeSubjects,
  ZooUpdateEntry,
  ZooVoteURLs,
} from './zoo-research';
export * from './zoo-research';
import type { ScientificAttribution } from './zoo-index';
export * from './zoo-index';
import type { JobLink, PublicationState, PublishedClaim } from './zoo-fleet';
export * from './zoo-fleet';

import type { GenerationLease, WeightAudit, ZooStreamEventName } from './zoo-release-types';

export * from './zoo-release-types';

/** Known family keys. Use families() for the current IAM-visible catalog. */
export const SPECIES = [
  'zen',
  'kai',
  'enso',
  'sekai',
  'jin',
  'satori',
  'zoo',
  'search',
  'guard',
  'agents',
] as const;

export type Species = (typeof SPECIES)[number] | (string & {});

export type GenerationStage =
  | 'research'
  | 'training'
  | 'qat'
  | 'gating'
  | 'staged'
  | 'public'
  | 'private'
  | (string & {});

export type StatusUpdateKind =
  | 'milestone'
  | 'training'
  | 'gate'
  | 'release'
  | 'blocker'
  | 'note'
  | (string & {});

export type Visibility = 'public' | 'private' | 'private_included' | (string & {});

// ── Request option & mutation body types ─────────────────────────────────────

export interface ScopeOpts {
  org?: string;
  includePrivate?: boolean;
}

export interface FamiliesOpts extends ScopeOpts {
  species?: Species;
  family?: string;
  q?: string;
}

export interface UpdatesOpts extends ScopeOpts {
  species?: Species;
  family?: string;
  generation?: string;
  kind?: StatusUpdateKind;
  limit?: number;
}

export interface ModelsOpts extends ScopeOpts {
  tier?: string;
  family?: string;
  status?: string;
  q?: string;
}

export interface RunsOpts extends ScopeOpts {
  exactModel?: boolean;
  study?: string;
  system?: string;
  model?: string;
  domain?: string;
  benchmark?: string;
  scientist?: string;
  outcome?: string;
  q?: string;
  limit?: number;
  cursor?: string;
}

export interface DatasetsOpts extends ScopeOpts {
  domain?: string;
  q?: string;
}

export interface CommonsOpts extends ScopeOpts {
  kind?: string;
  scope?: string;
  compatibleModel?: string;
  q?: string;
}

export interface MemoryBanksOpts extends ScopeOpts {
  kind?: string;
  scope?: string;
  compatibleModel?: string;
  q?: string;
}

export interface SubscribeReplayOpts extends ScopeOpts {
  /** Sequence cursor: replay all events with seq > cursor (default 0). */
  cursor?: number | bigint;
  species?: Species;
  family?: string;
  signal?: AbortSignal;
}

export interface ZooRealtimeConfig {
  protocol: 'zap';
  endpoint: string;
  wsEndpoint: string;
  subjects: ZooRealtimeSubjects;
}

export interface StreamOpts extends ScopeOpts {
  mode?: 'changes' | 'snapshot';
  species?: Species;
  family?: string;
  signal?: AbortSignal;
}

export interface UpdateGenerationBody {
  org?: string;
  stage?: ZooWorkflowStatus | 'research' | 'qat' | 'gating' | 'staged';
  visibility?: 'private';
  owner?: string;
  workstream?: string;
  summary?: string;
  docs_markdown?: string;
  next_milestone?: string;
  blockers?: string[];
  fencing_token?: number;
  holder?: string;
  track?: string;
}

export interface PostUpdateBody {
  org?: string;
  kind: StatusUpdateKind;
  title: string;
  body?: string;
  metrics?: Record<string, unknown>;
  commit_sha?: string;
  receipt_url?: string;
  visibility?: 'private';
}

// ── Response types ───────────────────────────────────────────────────────────

export interface UpstreamStatus {
  status: string;
  detail?: string;
  latency_ms?: number;
}

export interface HealthUpstreams {
  research: UpstreamStatus;
  models: UpstreamStatus;
  chain: UpstreamStatus;
}

export interface HealthOut {
  ok: boolean;
  subsystem: string;
  upstreams: HealthUpstreams;
}

export interface ModelFamilySummary {
  total: number;
  by_family: Record<string, number>;
}

export interface SatoriMilestone {
  id: string;
  title: string;
  status: string;
  evidence_runs: number;
  study_ids: string[];
  summary: string;
}

export interface FederatedOverview {
  mode: string;
  recorded_rounds: number;
  specs: string[];
  governance_url: string;
}

export interface MemoryBankOverview {
  total: number;
  public_count: number;
  endpoint: string;
  commons_total: number;
  commons_public: number;
  commons_endpoint: string;
  marketplace_url: string;
}

export interface ChainOverview {
  status: string;
  zoo_chain_id: number;
  zoo_height: number;
  zoo_has_quorum: boolean;
  hanzo_chain_id: number;
  hanzo_height: number;
  hanzo_has_quorum: boolean;
  qchain_height: number;
  quasar_has_quorum: boolean;
  state_root?: string;
}

export interface OverviewOut {
  realtime?: ZooRealtime;
  sources?: SourceReport;
  families_endpoint?: string;
  specimens_endpoint?: string;
  governance?: GovernanceLinks;
  visibility: Visibility;
  models: ModelFamilySummary;
  studies_total: number;
  runs_total: number;
  datasets_total: number;
  confirmed_improvements: number;
  falsifications: number;
  scientific_credit: number;
  satori_milestones: SatoriMilestone[];
  federated: FederatedOverview;
  memory_banks: MemoryBankOverview;
  chain: ChainOverview;
}

export interface FormatVariant {
  model_id?: string;
  revision?: string;
  name: string;
  format: string;
  precision?: string;
  size?: string;
  hf_repo?: string;
  hf_url?: string;
  sha256_ready: boolean;
  status: string;
  notes?: string;
}

export interface GateStatus {
  program: string;
  gate_total: number;
  bf16_gates_passed: number;
  quant_gates_passed: number;
  certified: boolean;
  receipt_refs: string[];
}

export interface GenerationRecord {
  id: string;
  family: string;
  species: string;
  model_family_name: string;
  name: string;
  title: string;
  order: number;
  stage: GenerationStage;
  visibility: Visibility;
  architecture: string;
  params_summary: string;
  context_length?: number;
  license: string;
  owner: string;
  workstream: string;
  summary: string;
  docs_markdown: string;
  hf_org?: string;
  hf_url?: string;
  sha256_verified: boolean;
  formats: FormatVariant[];
  model_ids: string[];
  gate: GateStatus;
  blockers: string[];
  next_milestone?: string;
  lease?: GenerationLease | null;
  leases?: GenerationLease[];
  updated_at?: string;
  updated_by?: string;
}

export interface FamilyReadiness {
  public_weights: number;
  certified_models: number;
  generations_total: number;
  public_generations: number;
  certified_generations: number;
  /** Null when managed assignments cannot be observed. */
  active_runs: number | null;
  formats: string[];
  stage_counts: Record<string, number>;
  bf16_gates_passed: number;
  quant_gates_passed: number;
  gates_total: number;
}

export interface FamilySummary {
  root_architecture?: string;
  base_models?: ZooBaseModelRef[];
  specimen_count?: number;
  open_weight?: boolean;
  default_license?: string;
  governance?: ZooFamilyGovernance;
  evolution_summary?: ZooEvolutionSummary;
  id: string;
  species: string;
  name: string;
  tagline: string;
  category: string;
  order: number;
  visibility: Visibility;
  description: string;
  organization: string;
  homepage_url?: string;
  readiness: FamilyReadiness;
  generations: GenerationRecord[];
}

export interface GlobalSpeciesSummary {
  species_total: number;
  generations_total: number;
  public_weights: number;
  certified_dual_12: number;
  /** Null when managed assignments cannot be observed. */
  active_runs: number | null;
  zen_generations_total: number;
  recent_updates_total: number;
}

export interface StatusUpdate {
  digest?: string;
  model?: string;
  id: string;
  family: string;
  species: string;
  generation: string;
  kind: StatusUpdateKind;
  title: string;
  body?: string;
  metrics?: Record<string, unknown>;
  commit_sha?: string;
  receipt_url?: string;
  visibility: Visibility;
  actor: string;
  created_at: string;
}

export interface FamiliesOut {
  visibility: Visibility;
  data: FamilySummary[];
  total: number;
  summary: GlobalSpeciesSummary;
}

export interface FamilyDetailOut {
  visibility: Visibility;
  family: FamilySummary;
  recent_runs: ZooRun[];
  recent_updates: StatusUpdate[];
  experiments_count: number;
}

export interface GenerationDetailOut {
  visibility: Visibility;
  family: string;
  species: string;
  generation: GenerationRecord;
  lease?: GenerationLease | null;
  leases?: GenerationLease[];
  audits?: WeightAudit[];
  benchmarks: Record<string, BenchmarkScore>;
  recent_runs: ZooRun[];
  recent_updates: StatusUpdate[];
}

export interface PostUpdateOut {
  visibility: Visibility;
  update: StatusUpdate;
}

export interface UpdatesOut {
  visibility: Visibility;
  data: StatusUpdate[];
  total: number;
}

export interface ModelPricing {
  prompt_per_1m_usd: number;
  completion_per_1m_usd: number;
  free: boolean;
}

export interface ModelRadar {
  math: number | null;
  science: number | null;
  coding: number | null;
  speed: number | null;
  efficiency: number | null;
  safety: number | null;
  continual_learning: number | null;
}

export interface BenchmarkScore {
  track?: string;
  cohort?: string;
  checkpoint_sha256?: string;
  receipt_sha256?: string;
  baseline_run?: string;
  score: number;
  unit: string;
  metric: string;
  delta_pp: number | null;
  run_id: string;
  completion: string;
  verified: boolean;
  measured_at?: string;
}

export interface ModelTelemetry {
  run_id?: string;
  measured_at?: string;
  track?: string;
  tok_per_sec?: number | null;
  ttft_ms?: number | null;
  rss_gb?: number | null;
  kv_cache_gb?: number | null;
}

export interface RunRef {
  evidence?: string;
  ended?: string;
  id: string;
  benchmark: string;
  study?: string;
  domain: string;
  outcome: string;
  completion: string;
  when?: string;
}

export interface MemoryBankRef {
  id: string;
  name: string;
  kind: string;
  scope: string;
  schema_version: string;
  verified: boolean;
  endpoint: string;
}

export interface ZooModel {
  job_link?: JobLink;
  publication?: PublicationState;
  published_summary?: string;
  published_claims?: PublishedClaim[];
  published_receipts?: string[];
  publish_gate_receipts?: boolean;
  releases?: Release[];
  variant_runs?: RunRef[];
  activity?: Activity;
  release?: Release;
  listed?: boolean;
  evidence?: EvidenceCounts;
  last_updated?: string;
  family_slug?: string;
  generation?: number;
  visibility?: string;
  availability?: string;
  foundation?: string;
  thinking_mode?: string;
  looping_mode?: string;
  capabilities?: string[];
  hardware_class?: string;
  shared_weights?: boolean;
  shared_weights_base?: string;
  paired_required?: boolean;
  certified?: boolean;
  gates_summary?: ZooGatesSummary;
  formats?: ZooModelFormat[];
  hf_repos?: string[];
  blockers?: string[];
  owner?: string;
  eta?: string;
  active_job_id?: string;
  notes?: string;
  updated_at?: string;
  id: string;
  name: string;
  family: string;
  tier?: string;
  architecture?: string;
  context_length?: number;
  pricing?: ModelPricing | null;
  status: string;
  license?: string;
  radar: ModelRadar;
  benchmarks: Record<string, BenchmarkScore>;
  telemetry?: ModelTelemetry | null;
  recent_runs: RunRef[];
  shared_memory_banks?: MemoryBankRef[];
}

export interface ModelsOut {
  sources?: SourceReport;
  visibility: Visibility;
  data: ZooModel[];
  total: number;
  by_family: Record<string, number>;
}

export interface ModelDetailOut {
  sources?: SourceReport;
  gate_specs?: ZooGateSpec[];
  provenance?: ZooModelProvenance;
  updates?: ZooUpdateEntry[];
  visibility: Visibility;
  model: ZooModel;
}

export interface DatasetSplit {
  name: string;
  items: number;
  definition?: string;
}

export interface ZooDataset {
  id: string;
  name: string;
  domain: string;
  splits: DatasetSplit[];
  item_count: number;
  decontamination_status: string;
  artifact_sha256s: string[];
  linked_studies: string[];
  linked_runs: string[];
  license?: string;
  origin?: string;
  tags: string[];
  visibility: Visibility;
}

export interface DatasetsOut {
  sources?: SourceReport;
  visibility: Visibility;
  data: ZooDataset[];
  total: number;
}

export interface ZooMeasure {
  category: string;
  metric: string;
  value: number;
  lo?: number | null;
  hi?: number | null;
  n?: number | null;
  of?: number | null;
}

export interface ZooRun {
  attribution?: ScientificAttribution;
  track?: string;
  receipt_sha256?: string;
  checkpoint_sha256?: string;
  evidence?: string;
  id: string;
  domain: string;
  model: string;
  study?: string;
  benchmark: string;
  split?: string;
  scientist?: string;
  outcome: string;
  completion: string;
  visibility: Visibility;
  baseline?: boolean;
  measures: ZooMeasure[];
  dataset_digest?: string;
  when?: string;
  ended?: string;
  notes?: string;
}

export interface RunsOut {
  sources?: SourceReport;
  visibility: Visibility;
  data: ZooRun[];
  total: number;
  next_cursor?: string;
}

export interface ZIPSpec {
  id: string;
  title: string;
  summary: string;
  url: string;
}

export interface FederatedRound {
  id: string;
  study?: string;
  model: string;
  benchmark?: string;
  outcome: string;
  completion: string;
  score?: number;
  metric?: string;
  artifact_hash?: string;
  verified: boolean;
  when?: string;
}

export interface AggregationStatus {
  algorithm: string;
  verified_receipts: number;
  rejected_receipts: number;
  pending_receipts: number;
}

export interface FederatedOut {
  sources?: SourceReport;
  visibility: Visibility;
  mode: string;
  specifications: ZIPSpec[];
  rounds: FederatedRound[];
  total_rounds: number;
  aggregation: AggregationStatus;
  governance_url: string;
}

export interface ChainNetworkState {
  key: string;
  brand: string;
  network: string;
  network_id: number;
  chain_id: number;
  genesis_hash?: string;
  aliases?: string[];
  height: number;
  quorum: number;
  committee_size: number;
  peers_connected: number;
  peers_expected: number;
  has_quorum: boolean;
}

export interface QChainState {
  height: number;
  tip_hash?: string;
  epoch: number;
  epoch_commitment_root?: string;
}

export interface QuasarServiceLease {
  service: string;
  epoch: number;
  owner_id: string;
}

export interface QuasarState {
  height: number;
  head_hash?: string;
  state_root?: string;
  public_state_hash?: string;
  quorum_term: number;
  has_quorum: boolean;
  committee_members_alive: number;
  quorum_threshold: number;
  kv?: QuasarServiceLease | null;
  sql?: QuasarServiceLease | null;
}

export interface PoAIAnchor {
  id: string;
  kind: string;
  artifact_sha256: string;
  study?: string;
  chain_id: number;
  anchor_status: string;
  recorded_at?: string;
}

export interface GovernanceLinks {
  vote_urls?: ZooVoteURLs;
  zoo_dao?: ZooGovernanceContract;
  hanzo_governor?: ZooGovernanceContract;
  lux_dao?: ZooGovernanceContract;
  families_endpoint?: string;
  specimens_endpoint?: string;
  zips_url: string;
  network_url: string;
  key_zips: string[];
}

export interface ChainOut {
  status: string;
  cached: boolean;
  fetched_at?: string;
  detail?: string;
  zoo_mainnet?: ChainNetworkState | null;
  hanzo_mainnet?: ChainNetworkState | null;
  qchain?: QChainState | null;
  quasar?: QuasarState | null;
  poai_anchors: PoAIAnchor[];
  governance: GovernanceLinks;
}

export interface MonetizationSpec {
  network: string;
  chain_id: number;
  asset: string;
  model: string;
  creator_share_bps: number;
  protocol_share_bps: number;
  settlement_status: string;
  on_chain_anchor: string | null;
  marketplace_url: string;
}

export interface MemoryBank {
  id: string;
  name: string;
  description: string;
  scope: string;
  kind: string;
  compatible_models: string[];
  schema_version: string;
  entry_count: number;
  artifact_sha256?: string;
  linked_studies: string[];
  verified: boolean;
  monetization: MonetizationSpec;
  privacy_guarantee: string;
}

export interface MemoryBanksOut {
  sources?: SourceReport;
  visibility: Visibility;
  data: MemoryBank[];
  total: number;
}

export interface CommonsArtifact {
  id: string;
  kind: string;
  sub_kind?: string;
  name: string;
  description: string;
  creator: string;
  scope: string;
  compatible_models: string[];
  parent_sha256?: string;
  artifact_sha256?: string;
  verification_status: string;
  schema_version?: string;
  entry_count?: number;
  linked_studies: string[];
  tags: string[];
  monetization: MonetizationSpec;
  privacy_guarantee: string;
}

export interface CommonsOut {
  sources?: SourceReport;
  visibility: Visibility;
  data: CommonsArtifact[];
  total: number;
  by_kind: Record<string, number>;
}

export interface ZooStreamSnapshot {
  visibility: Visibility;
  timestamp: string;
  families: FamilySummary[];
  summary: GlobalSpeciesSummary;
  updates: StatusUpdate[];
}

export interface ZooStreamEvent<T = unknown> {
  id?: string;
  event: ZooStreamEventName;
  data: T;
  rawData: string;
  retry?: number;
}

export interface ZooZapEvent<T = unknown> extends ZooStreamEvent<T> {
  seq: number;
  topic: string;
  org?: string;
  family?: string;
  species?: string;
  generation?: string;
  visibility?: Visibility;
  timestamp?: string;
}

export interface ZooReplayOut<T = unknown> {
  subId: number;
  latestSeq: number;
  topic: string;
  events: ZooZapEvent<T>[];
}
