// plugins — strictly typed client for the canonical /v1/plugins registry (HIP-1505).

import { value, type Call } from './answer';

export const PLUGIN_KINDS = ['native', 'oauth', 'key', 'channel', 'mcp'] as const;
export type PluginKind = (typeof PLUGIN_KINDS)[number];

export interface MCPToolMeta {
  name: string;
  qualifiedName?: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface PluginRecord {
  id: string;
  org: string;
  name: string;
  kind: PluginKind;
  description?: string;
  endpoint?: string;
  authHeader?: string;
  authRef?: string;
  hasSecret?: boolean;
  tools?: MCPToolMeta[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PluginListOpts {
  kind?: PluginKind;
  refresh?: boolean;
}

export interface PluginListOut {
  data: PluginRecord[];
  total: number;
}

export interface PluginCreateBody {
  id?: string;
  name: string;
  kind: PluginKind;
  description?: string;
  endpoint?: string;
  authHeader?: string;
  authRef?: string;
  authSecret?: string;
  tools?: MCPToolMeta[];
  discover?: boolean;
  enabled?: boolean;
}

export interface ProjectedTool {
  name: string;
  pluginId: string;
  toolName: string;
  endpoint: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface PluginToolsOut {
  tools: ProjectedTool[];
  total: number;
}

export interface PluginCallOut {
  pluginId: string;
  tool: string;
  result?: unknown;
}

function asTyped<T>(body: unknown): T {
  return body as T;
}

function seg(id: string): string {
  const s = id.trim();
  if (!s) throw new Error('plugin id must be non-empty');
  return encodeURIComponent(s);
}

function assertKind(kind: string): PluginKind {
  if (!(PLUGIN_KINDS as readonly string[]).includes(kind)) {
    throw new Error(`unsupported plugin kind "${kind}"; expected one of ${PLUGIN_KINDS.join(', ')}`);
  }
  return kind as PluginKind;
}

export class Plugins {
  constructor(private readonly call: Call) {}

  /** GET /v1/plugins */
  async list(opts?: PluginListOpts): Promise<PluginListOut> {
    const kind = opts?.kind !== undefined ? assertKind(opts.kind) : undefined;
    const reply = await this.call('GET', '/v1/plugins', {
      query: {
        kind,
        refresh: opts?.refresh ? 'true' : undefined,
      },
    });
    return value(reply, asTyped<PluginListOut>);
  }

  /** POST /v1/plugins */
  async create(body: PluginCreateBody): Promise<PluginRecord> {
    assertKind(body.kind);
    const reply = await this.call('POST', '/v1/plugins', { body });
    return value(reply, asTyped<PluginRecord>);
  }

  /** GET /v1/plugins/:id */
  async get(id: string, opts?: { refresh?: boolean }): Promise<PluginRecord> {
    const reply = await this.call('GET', `/v1/plugins/${seg(id)}`, {
      query: { refresh: opts?.refresh ? 'true' : undefined },
    });
    return value(reply, asTyped<PluginRecord>);
  }

  /** GET /v1/plugins/tools */
  async tools(opts?: { refresh?: boolean }): Promise<PluginToolsOut> {
    const reply = await this.call('GET', '/v1/plugins/tools', {
      query: { refresh: opts?.refresh ? 'true' : undefined },
    });
    return value(reply, asTyped<PluginToolsOut>);
  }

  /** POST /v1/plugins/:id/discover */
  async discover(id: string): Promise<PluginRecord> {
    const reply = await this.call('POST', `/v1/plugins/${seg(id)}/discover`, { body: {} });
    return value(reply, asTyped<PluginRecord>);
  }

  /** POST /v1/plugins/:id/call */
  async callTool(
    id: string,
    tool: string,
    argumentsObj?: Record<string, unknown>,
  ): Promise<PluginCallOut> {
    const reply = await this.call('POST', `/v1/plugins/${seg(id)}/call`, {
      body: {
        tool,
        ...(argumentsObj !== undefined ? { arguments: argumentsObj } : {}),
      },
    });
    return value(reply, asTyped<PluginCallOut>);
  }

  /** DELETE /v1/plugins/:id */
  async delete(id: string): Promise<unknown> {
    const reply = await this.call('DELETE', `/v1/plugins/${seg(id)}`);
    return value(reply, asTyped<unknown>);
  }
}
