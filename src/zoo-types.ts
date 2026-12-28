// zoo-types — typed request/response contracts for the /v1/zoo/* Global AI Zoo API.

import type { GenerationLease, WeightAudit, ZooStreamEventName } from './zoo-release-types';

export * from './zoo-release-types';

/** Canonical top-level AI species identifiers on /v1/zoo/families. */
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
  family?: string;
  status?: string;
  q?: string;
}

export interface RunsOpts extends ScopeOpts {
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

export interface StreamOpts extends ScopeOpts {
  /** Sequence cursor: replay events with seq > cursor before streaming live pushes. */
  cursor?: number | bigint;
  species?: Species;
  family?: string;
  signal?: AbortSignal;
}

export interface SubscribeReplayOpts extends ScopeOpts {
  /** Sequence cursor: replay all events with seq > cursor (default 0). */
  cursor?: number | bigint;
  species?: Species;
  family?: string;
  signal?: AbortSignal;
}

export interface ZooRealtimeSubjects {
  public: string;
  private: string;
}

export interface ZooRealtime {
  protocol: 'zap' | (string & {});
  endpoint: string;
  ws_endpoint: string;
  subjects: ZooRealtimeSubjects;
}

export interface ZooRealtimeConfig {
  protocol: 'zap';
  endpoint: string;
  wsEndpoint: string;
  subjects: ZooRealtimeSubjects;
}

export interface UpdateGenerationBody {
  org?: string;
  stage?: GenerationStage;
  visibility?: 'public' | 'private';
  owner?: string;
  workstream?: string;
  summary?: string;
  docs_markdown?: string;
  next_milestone?: string;
  sha256_verified?: boolean;
  bf16_gates_passed?: number;
  quant_gates_passed?: number;
  gate_total?: number;
  gate_program?: string;
  receipt_refs?: string[];
  formats?: FormatVariant[];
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
  visibility?: 'public' | 'private';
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
  realtime?: ZooRealtime;
}

export interface FormatVariant {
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
  generations_total: number;
  public_generations: number;
  certified_generations: number;
  active_runs: number;
  formats: string[];
  stage_counts: Record<string, number>;
  bf16_gates_passed: number;
  quant_gates_passed: number;
  gates_total: number;
}

export interface FamilySummary {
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
  active_runs: number;
  zen_generations_total: number;
  recent_updates_total: number;
}

export interface StatusUpdate {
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
  tok_per_sec?: number | null;
  ttft_ms?: number | null;
  rss_gb?: number | null;
  kv_cache_gb?: number | null;
}

export interface RunRef {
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
  visibility: Visibility;
  data: ZooModel[];
  total: number;
  by_family: Record<string, number>;
}

export interface ModelDetailOut {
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
  visibility: Visibility;
  data: CommonsArtifact[];
  total: number;
  by_kind: Record<string, number>;
}

export interface ZooStreamEvent<T = unknown> {
  seq: number;
  topic: string;
  event: ZooStreamEventName;
  org?: string;
  family?: string;
  species?: string;
  generation?: string;
  visibility?: Visibility;
  timestamp?: string;
  data: T;
  rawData: string;
}

export interface ZooReplayOut<T = unknown> {
  subId: number;
  latestSeq: number;
  topic: string;
  events: ZooStreamEvent<T>[];
}
