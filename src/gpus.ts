// gpus — strictly typed client for /v1/gpus and /v1/research/dispatch with Zoo/Science lineage & progress.

import { value, type Call } from './answer';

export interface GpuProgress {
  pct?: number;
  progress_pct?: number;
  step?: number;
  total_steps?: number;
  phase?: string;
  stage?: string;
  message?: string;
  metrics?: Record<string, unknown>;
}

export interface GpuJob {
  id: string;
  runId?: string;
  namespace?: string;
  type?: string;
  status: string;
  gpu?: string;
  gpu_index?: number;
  worker?: string;
  worker_node?: string;
  label?: string;
  attempt?: number;
  startTime?: string;
  closeTime?: string;
  lastHeartbeat?: string;
  leaseExpiry?: string;
  failureCause?: string;
  result?: unknown;
  zoo_family?: string;
  zooFamily?: string;
  species?: string;
  study_id?: string;
  experiment_id?: string;
  hypothesis_id?: string;
  lineage_id?: string;
  lineageId?: string;
  science_run_id?: string;
  progress?: GpuProgress;
  progress_pct?: number;
  step?: number;
  total_steps?: number;
  stage?: string;
}

export interface Gpu {
  id: string;
  device_id: string;
  index: number;
  name: string;
  backend?: string;
  memory_gb?: number;
  utilization_pct?: number;
  status: string;
  active_job_id?: string;
  queued: number;
  source?: string;
  hostname?: string;
}

export interface GpuDetail extends Gpu {
  device?: {
    id: string;
    name?: string;
    state?: string;
    fleet?: boolean;
    execution_classes?: string[];
  };
  active_job?: GpuJob;
  queue_depth: number;
}

export interface GpuListOpts {
  device_id?: string;
  backend?: string;
  idle?: boolean;
  min_memory_gb?: number;
}

export interface GpuListOut {
  gpus: Gpu[];
  degraded?: unknown[];
}

export interface GpuQueueOpts {
  gpu?: string;
  device_id?: string;
  status?: string;
  zoo_family?: string;
  study_id?: string;
  experiment_id?: string;
  lineage_id?: string;
}

export interface GpuQueueOut {
  queue?: GpuJob[];
  jobs?: GpuJob[];
  data?: GpuJob[];
}

export interface GpuRunBody {
  id?: string;
  type?: string;
  gpu?: string;
  device_id?: string;
  command?: string | string[];
  input?: Record<string, unknown>;
  backend?: string;
  memory_gb?: number;
  timeout_seconds?: number;
  attempts?: number;
  when_idle_only?: boolean;
  zoo_family?: string;
  species?: string;
  study_id?: string;
  experiment_id?: string;
  hypothesis_id?: string;
  lineage_id?: string;
  science_run_id?: string;
}

export interface ResearchDispatchBody {
  kind: 'build' | 'test' | 'train' | 'bench';
  repo: string;
  ref?: string;
  command: string;
  study_id?: string;
  experiment_id?: string;
  zoo_family?: string;
  species?: string;
  lineage_id?: string;
  hypothesis_id?: string;
  budget_micro_usd?: number;
  timeout_seconds?: number;
  idempotency_key?: string;
}

export interface ResearchDispatchReceipt {
  id: string;
  scheduler_id: string;
  ledger_receipt_id: string;
  ledger_receipt_sha256: string;
  status: string;
  budget_micro_usd?: number;
  timeout_seconds?: number;
  deduplicated?: boolean;
  zoo_family?: string;
  species?: string;
  lineage_id?: string;
  hypothesis_id?: string;
  progress?: GpuProgress;
}

function asTyped<T>(body: unknown): T {
  return body as T;
}

function seg(id: string, label: string): string {
  const s = id.trim();
  if (!s) throw new Error(`${label} must be non-empty`);
  return encodeURIComponent(s);
}

export class Gpus {
  constructor(private readonly call: Call) {}

  /** GET /v1/gpus */
  async list(opts?: GpuListOpts): Promise<GpuListOut> {
    const reply = await this.call('GET', '/v1/gpus', {
      query: {
        device_id: opts?.device_id,
        backend: opts?.backend,
        idle: opts?.idle ? 'true' : undefined,
        min_memory_gb: opts?.min_memory_gb,
      },
    });
    return value(reply, asTyped<GpuListOut>);
  }

  /** GET /v1/gpus/:id */
  async get(gpuId: string): Promise<GpuDetail> {
    const reply = await this.call('GET', `/v1/gpus/${seg(gpuId, 'gpu id')}`);
    return value(reply, asTyped<GpuDetail>);
  }

  /** GET /v1/gpus/queue */
  async queue(opts?: GpuQueueOpts): Promise<GpuJob[]> {
    const reply = await this.call('GET', '/v1/gpus/queue', {
      query: {
        gpu: opts?.gpu,
        device_id: opts?.device_id,
        status: opts?.status,
        zoo_family: opts?.zoo_family?.trim().toLowerCase(),
        study_id: opts?.study_id,
        experiment_id: opts?.experiment_id,
        lineage_id: opts?.lineage_id,
      },
    });
    return value(reply, (raw) => {
      if (Array.isArray(raw)) return raw as GpuJob[];
      const env = (raw ?? {}) as GpuQueueOut;
      return env.queue ?? env.jobs ?? env.data ?? [];
    });
  }

  /** GET /v1/gpus/queue/:id */
  async job(jobId: string): Promise<GpuJob> {
    const reply = await this.call('GET', `/v1/gpus/queue/${seg(jobId, 'job id')}`);
    return value(reply, asTyped<GpuJob>);
  }

  /** POST /v1/gpus/run or POST /v1/gpus/:id/run */
  async run(body: GpuRunBody): Promise<GpuJob> {
    const target = body.gpu?.trim();
    const path = target ? `/v1/gpus/${encodeURIComponent(target)}/run` : '/v1/gpus/run';
    const normalized: GpuRunBody = {
      ...body,
      ...(body.zoo_family ? { zoo_family: body.zoo_family.trim().toLowerCase() } : {}),
      ...(body.species ? { species: body.species.trim().toLowerCase() } : {}),
    };
    const reply = await this.call('POST', path, { body: normalized });
    return value(reply, asTyped<GpuJob>);
  }

  /** DELETE /v1/gpus/queue/:id */
  async cancel(jobId: string): Promise<unknown> {
    const reply = await this.call('DELETE', `/v1/gpus/queue/${seg(jobId, 'job id')}`);
    return value(reply, asTyped<unknown>);
  }

  /** POST /v1/research/dispatch */
  async dispatchResearch(body: ResearchDispatchBody): Promise<ResearchDispatchReceipt> {
    const normalized: ResearchDispatchBody = {
      ...body,
      ...(body.zoo_family ? { zoo_family: body.zoo_family.trim().toLowerCase() } : {}),
      ...(body.species ? { species: body.species.trim().toLowerCase() } : {}),
    };
    const reply = await this.call('POST', '/v1/research/dispatch', { body: normalized });
    return value(reply, asTyped<ResearchDispatchReceipt>);
  }

  /** POST /v1/research/dispatch/:id/cancel */
  async cancelResearch(dispatchId: string, reason?: string): Promise<unknown> {
    const reply = await this.call(
      'POST',
      `/v1/research/dispatch/${seg(dispatchId, 'dispatch id')}/cancel`,
      { body: reason ? { reason } : {} },
    );
    return value(reply, asTyped<unknown>);
  }
}
