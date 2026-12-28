// science — /v1/science: every build, test, benchmark, eval, training and model run.
//
//     const c = new Client();
//     const made = await c.science.runs.create({ dispatch: true, kind: 'test', target: 'dgx', command: 'make test' });
//     await c.science.runs.get(made.run_id);
//     await c.science.machines.list();
//
// Cloud resolves `target` (a device id or a machine name) and picks the queue.

import { value, type Call } from './answer';
import type { ScienceRunLineage } from './models';

export type RunKind = 'build' | 'test' | 'bench' | 'eval' | 'train' | 'serve' | 'dataset' | 'neural_edit';

export interface RunSpec {
  /** Queue the command on a machine. Without it the run is recorded. */
  dispatch?: boolean;
  /** `eval` when unstated. */
  kind?: RunKind;
  command?: string;
  /** A device id or a machine name. Cloud chooses when unstated. */
  target?: string;
  /** CPU, CUDA, NVFP4, METAL, ROCM or VULKAN. A build or test without one runs on the CPU. */
  required_backend?: string;
  memory_gb?: number;
  timeout_seconds?: number;
  artifact_paths?: string[];
  repo?: string;
  ref?: string;
  /** A bench, eval or train names a study and a distinct benchmark. */
  study_id?: string;
  benchmark_id?: string;
  candidate_id?: string;
  hypothesis_id?: string;
  run_id?: string;
  idempotency_key?: string;
  retry?: boolean;
}

export interface RunReceipt {
  run_id: string;
  kind: RunKind;
  dispatched: boolean;
  pre_registered: boolean;
  factory_task_id?: string;
  /** Device id the run was queued for. */
  machine?: string;
  /** Why the run is not expected to start at once. */
  waiting?: string;
}

export interface Run {
  run_id: string;
  job_id: string;
  kind?: RunKind;
  state: 'queued' | 'running' | 'stalled' | 'completed' | 'failed' | 'canceled';
  machine?: string;
  machine_name?: string;
  asked_by?: string;
  waiting?: string;
  target?: string;
  command?: string;
  required_backend?: string;
  memory_gb?: number;
  timeout_seconds?: number;
  artifact_paths?: string[];
  candidate_id?: string;
  mode?: string;
  repo?: string;
  ref?: string;
  study_id?: string;
  benchmark_id?: string;
  submitted_at?: string;
  started_at?: string;
  ended_at?: string;
  attempt?: number;
  exit_code?: number;
  output_tail?: string;
  artifacts?: unknown[];
  error?: string;
  memory_used_gb?: number;
  memory_peak_gb?: number;
  /** Every operation recorded under the run id, when there is any. */
  lineage?: ScienceRunLineage;
}

export interface RunFilter {
  study?: string;
  benchmark?: string;
  candidate?: string;
  kind?: RunKind;
}

export interface Machine {
  device_id: string;
  name: string;
  os?: string;
  owner?: string;
  online: boolean;
  last_seen?: string;
  memory_gb?: number;
  memory_free_gb?: number;
  memory_reserved_gb?: number;
  memory_used_gb?: number;
  /** Why a run queued for it would not start. */
  waiting?: string;
  /** Ids of the runs it is executing. */
  runs: string[];
}

export interface Canceled {
  run_id: string;
  job_id: string;
}

const RUNS = '/v1/science/runs';

function run(id: string): string {
  const s = id.trim();
  if (!s) throw new Error('run id must be non-empty');
  return `${RUNS}/${encodeURIComponent(s)}`;
}

export class Runs {
  constructor(private readonly call: Call) {}

  /** POST /v1/science/runs */
  async create(spec: RunSpec): Promise<RunReceipt> {
    const reply = await this.call('POST', RUNS, { body: spec });
    return value(reply, (raw) => raw as RunReceipt);
  }

  /** GET /v1/science/runs */
  async list(filter: RunFilter = {}): Promise<{ runs: Run[] }> {
    const reply = await this.call('GET', RUNS, { query: { ...filter } });
    return value(reply, (raw) => raw as { runs: Run[] });
  }

  /** GET /v1/science/runs/:run_id */
  async get(runId: string): Promise<Run> {
    const reply = await this.call('GET', run(runId));
    return value(reply, (raw) => raw as Run);
  }

  /** POST /v1/science/runs/:run_id/cancel */
  async cancel(runId: string, reason?: string): Promise<Canceled> {
    const reply = await this.call('POST', `${run(runId)}/cancel`, { body: reason ? { reason } : {} });
    return value(reply, (raw) => raw as Canceled);
  }
}

export class Machines {
  constructor(private readonly call: Call) {}

  /** GET /v1/science/machines */
  async list(): Promise<Machine[]> {
    const reply = await this.call('GET', '/v1/science/machines');
    return value(reply, (raw) => (raw as { machines: Machine[] }).machines);
  }
}

export class Science {
  readonly runs: Runs;
  readonly machines: Machines;

  constructor(call: Call) {
    this.runs = new Runs(call);
    this.machines = new Machines(call);
  }
}
