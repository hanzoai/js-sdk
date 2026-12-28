// autopilot — strictly typed client for the canonical /v1/autopilot IFTTT API.

import { value, type Call } from './answer';

export interface AutopilotAction {
  name?: string;
  provider: string;
  action: string;
  input?: Record<string, unknown>;
}

export interface AutopilotRuleIn {
  name: string;
  if: Record<string, unknown>;
  filter?: Record<string, unknown>;
  then: AutopilotAction[];
  enabled?: boolean;
  folderId?: string;
  externalId?: string;
}

export interface AutopilotGraphNode {
  id: string;
  kind: string;
  data?: Record<string, unknown>;
}

export interface AutopilotGraphEdge {
  id?: string;
  source: string;
  target: string;
  branch?: string;
  condition?: string;
}

export interface AutopilotFlowGraph {
  schema: string;
  name?: string;
  nodes: AutopilotGraphNode[];
  edges: AutopilotGraphEdge[];
}

export interface AutopilotCompileOut {
  name: string;
  trigger?: Record<string, unknown>;
  graph: AutopilotFlowGraph;
  steps?: Array<{ name: string; provider: string; action: string; tool: string }>;
}

export interface AutopilotRecord {
  id: string;
  name?: string;
  status?: string;
  [key: string]: unknown;
}

export interface AutopilotListOut {
  data: AutopilotRecord[];
}

function asTyped<T>(body: unknown): T {
  return body as T;
}

function seg(id: string, label: string): string {
  const s = id.trim();
  if (!s) throw new Error(`${label} must be non-empty`);
  return encodeURIComponent(s);
}

export class Autopilot {
  constructor(private readonly call: Call) {}

  /** POST /v1/autopilot/compile */
  async compile(rule: AutopilotRuleIn): Promise<AutopilotCompileOut> {
    const reply = await this.call('POST', '/v1/autopilot/compile', { body: rule });
    return value(reply, asTyped<AutopilotCompileOut>);
  }

  /** GET /v1/autopilot/rules */
  async listRules(): Promise<AutopilotListOut> {
    const reply = await this.call('GET', '/v1/autopilot/rules');
    return value(reply, asTyped<AutopilotListOut>);
  }

  /** POST /v1/autopilot/rules */
  async createRule(rule: AutopilotRuleIn): Promise<AutopilotRecord> {
    const reply = await this.call('POST', '/v1/autopilot/rules', { body: rule });
    return value(reply, asTyped<AutopilotRecord>);
  }

  /** GET /v1/autopilot/rules/:id */
  async getRule(id: string): Promise<AutopilotRecord> {
    const reply = await this.call('GET', `/v1/autopilot/rules/${seg(id, 'rule id')}`);
    return value(reply, asTyped<AutopilotRecord>);
  }

  /** DELETE /v1/autopilot/rules/:id */
  async deleteRule(id: string): Promise<unknown> {
    const reply = await this.call('DELETE', `/v1/autopilot/rules/${seg(id, 'rule id')}`);
    return value(reply, asTyped<unknown>);
  }

  /** GET /v1/autopilot/flows/:id/compile */
  async compileFlow(id: string): Promise<AutopilotFlowGraph> {
    const reply = await this.call('GET', `/v1/autopilot/flows/${seg(id, 'flow id')}/compile`);
    return value(reply, asTyped<AutopilotFlowGraph>);
  }

  /** GET /v1/autopilot/flows */
  async listFlows(): Promise<AutopilotListOut> {
    const reply = await this.call('GET', '/v1/autopilot/flows');
    return value(reply, asTyped<AutopilotListOut>);
  }

  /** GET /v1/autopilot/flows/:id */
  async getFlow(id: string): Promise<AutopilotRecord> {
    const reply = await this.call('GET', `/v1/autopilot/flows/${seg(id, 'flow id')}`);
    return value(reply, asTyped<AutopilotRecord>);
  }

  /** POST /v1/autopilot/flows/:id/run */
  async runFlow(id: string, payload?: Record<string, unknown>): Promise<AutopilotRecord> {
    const reply = await this.call('POST', `/v1/autopilot/flows/${seg(id, 'flow id')}/run`, {
      body: payload ?? {},
    });
    return value(reply, asTyped<AutopilotRecord>);
  }

  /** POST /v1/autopilot/flows/:id/enable */
  async enableFlow(id: string): Promise<AutopilotRecord> {
    const reply = await this.call('POST', `/v1/autopilot/flows/${seg(id, 'flow id')}/enable`, {
      body: {},
    });
    return value(reply, asTyped<AutopilotRecord>);
  }

  /** POST /v1/autopilot/flows/:id/disable */
  async disableFlow(id: string): Promise<AutopilotRecord> {
    const reply = await this.call('POST', `/v1/autopilot/flows/${seg(id, 'flow id')}/disable`, {
      body: {},
    });
    return value(reply, asTyped<AutopilotRecord>);
  }

  /** DELETE /v1/autopilot/flows/:id */
  async deleteFlow(id: string): Promise<unknown> {
    const reply = await this.call('DELETE', `/v1/autopilot/flows/${seg(id, 'flow id')}`);
    return value(reply, asTyped<unknown>);
  }

  /** GET /v1/autopilot/runs */
  async listRuns(): Promise<AutopilotListOut> {
    const reply = await this.call('GET', '/v1/autopilot/runs');
    return value(reply, asTyped<AutopilotListOut>);
  }

  /** GET /v1/autopilot/runs/:id */
  async getRun(id: string): Promise<AutopilotRecord> {
    const reply = await this.call('GET', `/v1/autopilot/runs/${seg(id, 'run id')}`);
    return value(reply, asTyped<AutopilotRecord>);
  }
}
