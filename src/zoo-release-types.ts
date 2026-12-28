// zoo-release-types — typed request/response contracts for atomic generation
// leases, per-weight Release Audit Matrix, confirmation sign-off, and SSE events.

import type { GenerationStage, ScopeOpts, Species, Visibility } from './zoo-types';

/** Canonical Server-Sent Events emitted on GET /v1/zoo/stream. */
export const ZOO_STREAM_EVENTS = [
  'snapshot',
  'generation_updated',
  'status_update',
  'lease_claimed',
  'lease_renewed',
  'lease_released',
  'audit_updated',
  'audit_confirmed',
  'agent_heartbeat',
  'agent_deleted',
  'publication_changed',
  'revision_saved',
  'update_posted',
  'model_updated',
  'gate_updated',
] as const;

export type ZooStreamEventName = (typeof ZOO_STREAM_EVENTS)[number] | (string & {});

export type LeaseMode = 'exclusive' | 'branch' | (string & {});

export type AuditCheckStatus = 'pass' | 'reported' | 'fail' | 'pending' | 'stale' | (string & {});

export type WeightAuditStatus =
  | 'confirmed'
  | 'ready'
  | 'pending'
  | 'stale'
  | 'failing'
  | (string & {});

// ── Atomic Generation Leases ─────────────────────────────────────────────────

export interface GenerationLease {
  family: string;
  species?: string;
  generation: string;
  track: string;
  mode: LeaseMode;
  active: boolean;
  holder?: string;
  work?: string;
  node?: string;
  job_id?: string;
  fencing_token: number;
  claimed_at?: string;
  renewed_at?: string;
  expires_at?: string;
  ttl_seconds?: number;
}

export interface ClaimLeaseBody {
  org?: string;
  holder?: string;
  agent_id?: string;
  work?: string;
  node?: string;
  job_id?: string;
  track?: string;
  mode?: LeaseMode;
  ttl_seconds?: number;
  force?: boolean;
}

export interface RenewLeaseBody {
  org?: string;
  holder?: string;
  agent_id?: string;
  track?: string;
  fencing_token: number;
  ttl_seconds?: number;
  work?: string;
  node?: string;
  job_id?: string;
}

export interface ReleaseLeaseBody {
  org?: string;
  holder?: string;
  agent_id?: string;
  track?: string;
  fencing_token?: number;
  force?: boolean;
}

export interface LeaseOut {
  visibility: Visibility;
  lease: GenerationLease;
}

// ── Release Audit Matrix & Confirmation Sign-Off ─────────────────────────────

export interface AuditCheck {
  status: AuditCheckStatus;
  score?: number | null;
  summary?: string;
  receipt_url?: string;
  measured_sha256?: string;
}

export interface WeightAuditChecks {
  identity: AuditCheck;
  propaganda: AuditCheck;
  privacy: AuditCheck;
  safety: AuditCheck;
  benchmarks: AuditCheck;
  performance: AuditCheck;
  checksum_provenance: AuditCheck;
}

/** Reporter claims are separate from fields derived by Science. */
export interface AuditDeclaration {
  hf_sha256_match: boolean;
  gate_program?: string;
  gates_passed: number;
  gates_total: number;
}

export interface WeightAudit {
  reported?: AuditDeclaration;
  evidence_digest?: string;
  family: string;
  species: string;
  generation: string;
  artifact_key: string;
  format: string;
  hf_repo: string;
  hf_url?: string;
  hf_revision?: string;
  weight_sha256: string;
  hf_sha256_match: boolean;
  sha_verified: boolean;
  decode_tok_s?: number | null;
  ttft_ms?: number | null;
  peak_vram_gib?: number | null;
  gate_program?: string;
  gates_passed: number;
  gates_total: number;
  track?: string;
  visibility: Visibility;
  checks: WeightAuditChecks;
  status: WeightAuditStatus;
  confirmed: boolean;
  confirmed_by?: string;
  confirmed_at?: string;
  confirmed_sha256?: string;
  confirm_note?: string;
  updated_at?: string;
  updated_by?: string;
}

export interface RecordAuditBody {
  org?: string;
  artifact_key?: string;
  format: string;
  hf_repo: string;
  hf_revision: string;
  weight_sha256: string;
  hf_sha256_match?: boolean;
  decode_tok_s?: number | null;
  ttft_ms?: number | null;
  peak_vram_gib?: number | null;
  gate_program?: string;
  gates_passed?: number;
  gates_total?: number;
  track?: string;
  visibility?: 'private';
  checks: Partial<WeightAuditChecks>;
}

export interface ConfirmAuditBody {
  /** From the current ready or confirmed report. Required for revocation too. */
  evidence_digest: string;
  org?: string;
  artifact_key: string;
  weight_sha256: string;
  confirmed: boolean;
  note?: string;
}

export interface WeightAuditOut {
  visibility: Visibility;
  audit: WeightAudit;
}

export interface ReleaseIndexOpts extends ScopeOpts {
  species?: Species;
  family?: string;
  status?: WeightAuditStatus;
  confirmed?: boolean | 'true' | 'false' | (string & {});
}

export interface ReleaseIndexSummary {
  total_artifacts: number;
  confirmed_artifacts: number;
  audited_artifacts: number;
  ready_artifacts: number;
  stale_artifacts: number;
  failing_artifacts: number;
  pending_artifacts: number;
  active_leases: number;
  branch_tracks: number;
}

export interface ReleaseIndexEntry {
  family: string;
  family_name: string;
  species: string;
  generation: string;
  generation_name: string;
  stage: GenerationStage;
  visibility: Visibility;
  audit: WeightAudit;
  lease?: GenerationLease | null;
  leases?: GenerationLease[];
}

export interface ReleaseIndexGroup {
  family: string;
  family_name: string;
  species: string;
  entries: ReleaseIndexEntry[];
}

export interface ReleaseIndexOut {
  visibility: Visibility;
  summary: ReleaseIndexSummary;
  data: ReleaseIndexEntry[];
  by_lineage: ReleaseIndexGroup[];
  total: number;
}
