// Hanzo Zoo. The application owns the research workspace. Network data is
// available through separate read operations with its own provenance.

import { Fault, value, type Call, type Query } from './answer';
import { checkCandidate, checkRecent, checkRun } from './zoo-candidate';
import type {
  AgentDeleteOut,
  AgentHeartbeat,
  AgentHeartbeatIn,
  AgentHeartbeatOut,
  FleetOpts,
  FleetOut,
  ZooPublishUpdateIn,
  ChainOut,
  ClaimLeaseBody,
  IndexOpts,
  IndexOut,
  DashboardOut,
  Revision,
  RevisionIn,
  RevisionsOut,
  ZooAncestorsOut,
  ZooDescendantsOut,
  ZooGateUpdateIn,
  ZooGenerationDetailOut,
  ZooGenerationsOut,
  ZooHomeOut,
  ZooSpecimenOut,
  ZooStatusUpdateIn,
  ZooUpdateEntry,
  ZooUpdatePostIn,
  CommonsArtifact,
  CommonsOpts,
  CommonsOut,
  ConfirmAuditBody,
  DatasetsOpts,
  DatasetsOut,
  FamiliesOpts,
  FamiliesOut,
  FamilyDetailOut,
  FederatedOut,
  GenerationDetailOut,
  HealthOut,
  LeaseOut,
  MemoryBank,
  MemoryBanksOpts,
  MemoryBanksOut,
  ModelDetailOut,
  ModelsOpts,
  ModelsOut,
  OverviewOut,
  PostUpdateBody,
  PostUpdateOut,
  RecordAuditBody,
  ReleaseIndexOpts,
  ReleaseIndexOut,
  ReleaseLeaseBody,
  RenewLeaseBody,
  RunsOpts,
  RunsOut,
  ScopeOpts,
  StreamOpts,
  UpdateGenerationBody,
  UpdatesOpts,
  UpdatesOut,
  WeightAuditOut,
  ZooStreamEvent,
} from './zoo-types';

import { NativeZoo } from './zoo-native';
import type { ZooWebSocketCtor } from './zoo-zap';

export * from './zoo-types';
export * from './zoo-zap';

// ── Transport contract & SSE parser ──────────────────────────────────────────

export interface ZooTransport {
  readonly base: string;
  readonly call: Call;
  readonly token?: (refresh?: boolean) => Promise<string | undefined>;
  readonly WebSocket?: ZooWebSocketCtor;
  readonly stream: (path: string, query?: Query, signal?: AbortSignal) => Promise<Response>;
}

function segment(id: string): string {
  if (!id.trim() || id === '.' || id === '..') throw new TypeError('Expected a Zoo identifier');
  return encodeURIComponent(id);
}

function agentID(id: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9.:_-]{0,127}$/.test(id)) throw new TypeError('Invalid agent identifier');
  return segment(id);
}

function declared(a: AgentHeartbeat): boolean {
  return !!(a?.source === 'declared' && !('candidate_id' in a) && !('attribution' in a) && a.agent_id && a.last_heartbeat_at && a.updated_at && a.status);
}

function digest(s: string): string {
  const hex = s.trim().toLowerCase().replace(/^sha256:/, '');
  if (!/^[a-f0-9]{64}$/.test(hex)) throw new TypeError('Expected a SHA-256 digest');
  return hex;
}

function reviewedSubject(out: ModelDetailOut, id: string): string | undefined {
  const gates = out.model?.gates_summary;
  if (out.visibility === 'private_included' && out.model?.id === id.toLowerCase() &&
      out.model.certified === true && gates?.paired_certified === true && gates.publication_allowed === true &&
      typeof gates.subject_digest === 'string' && /^[a-f0-9]{64}$/.test(gates.subject_digest)) {
    return gates.subject_digest;
  }
  return undefined;
}

function publicationMatches(out: ModelDetailOut, id: string, request: ZooPublishUpdateIn): boolean {
  const p = out.model?.publication;
  if (reviewedSubject(out, id) !== request.subject_digest || p?.subject_digest !== request.subject_digest ||
      (request.published_summary !== undefined && (p.published_summary ?? '') !== request.published_summary) ||
      (request.publish_gate_receipts !== undefined && p.publish_gate_receipts !== request.publish_gate_receipts)) {
    return false;
  }
  const claims = p.published_claims ?? [];
  const requested = request.published_claims;
  if (!Array.isArray(claims) || (requested && requested.length !== claims.length)) return false;
  const seen = new Set<string>();
  return claims.every((claim, i) => {
    if (typeof claim?.id !== 'string' || !/^[a-f0-9]{64}$/.test(claim.id) || seen.has(claim.id)) return false;
    seen.add(claim.id);
    if (!requested) return true;
    const decision = requested[i];
    return !!decision && (decision.id === undefined || claim.id === decision.id) &&
      claim.label === decision.label && claim.value === decision.value && claim.track === decision.track &&
      claim.methodology === decision.methodology && claim.receipt_ref === decision.receipt_ref;
  });
}

function scopeQuery(opts?: ScopeOpts): Query {
  return {
    org: opts?.org,
    include_private: opts?.includePrivate,
  };
}

function expectedScope(opts?: ScopeOpts): string {
  return opts?.includePrivate === true ? 'private_included' : 'public';
}

function asTyped<T>(body: unknown): T {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length) {
    throw new Fault(502, 'invalid_response', 'Expected a Zoo JSON record', '');
  }
  return body as T;
}

function parseSSEData(raw: string): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

/**
 * Incremental WHATWG Server-Sent Events parser over a Fetch Response stream.
 * Handles multi-line `data:`, CRLF/CR/LF line endings, comments, and UTF-8
 * code points split across chunk boundaries with zero polling.
 */
async function* parseSSEStream(res: Response): AsyncGenerator<ZooStreamEvent, void, unknown> {
  const body = res.body;
  if (!body) return;

  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let afterCR = false;
  let eventName = '';
  let dataLines: string[] = [];
  let lastId: string | undefined;
  let retry: number | undefined;

  const dispatch = (): ZooStreamEvent | undefined => {
    if (!dataLines.length) {
      eventName = '';
      return undefined;
    }
    const rawData = dataLines.join('\n');
    const event = eventName || 'message';
    eventName = '';
    dataLines = [];
    if (rawData === '[DONE]') return undefined;
    const out: ZooStreamEvent = {
      event,
      data: parseSSEData(rawData),
      rawData,
    };
    if (lastId !== undefined) out.id = lastId;
    if (retry !== undefined) out.retry = retry;
    return out;
  };

  const processLine = (line: string): ZooStreamEvent | undefined => {
    if (line === '') return dispatch();
    if (line.startsWith(':')) return undefined;
    const idx = line.indexOf(':');
    const field = idx === -1 ? line : line.slice(0, idx);
    let val = idx === -1 ? '' : line.slice(idx + 1);
    if (val.startsWith(' ')) val = val.slice(1);
    if (field === 'event') eventName = val;
    else if (field === 'data') dataLines.push(val);
    else if (field === 'id' && !val.includes('\0')) lastId = val;
    else if (field === 'retry' && /^\d+$/.test(val)) retry = Number(val);
    return undefined;
  };

  try {
    while (true) {
      const { value: chunk, done } = await reader.read();
      if (done) break;
      // CRLF can be split between transport chunks. Its LF must not end a frame twice.
      let text = decoder.decode(chunk, { stream: true });
      if (!text) continue;
      if (afterCR && text[0] === '\n') text = text.slice(1);
      afterCR = text.endsWith('\r');
      buffer += text.replace(/\r\n?/g, '\n');
      let nl = buffer.indexOf('\n');
      while (nl !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        const ev = processLine(line);
        if (ev) yield ev;
        nl = buffer.indexOf('\n');
      }
    }
    // A disconnected, incomplete event is never a committed update.
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

// ── Zoo client resource ──────────────────────────────────────────────────────

export class Zoo extends NativeZoo {

  private async read<T>(path: string, opts?: ScopeOpts, params?: Query): Promise<T> {
    const reply = await this.transport.call('GET', '/v1/zoo' + path, {
      query: { ...scopeQuery(opts), ...params },
    });
    return value(reply, asTyped<T>);
  }

  private async post<T>(path: string, body: object): Promise<T> {
    const reply = await this.transport.call('POST', '/v1/zoo' + path, { body });
    return value(reply, asTyped<T>);
  }

  /** The server publishes its versioned release policy in gate_specs. */
  home(opts?: ScopeOpts): Promise<ZooHomeOut> {
    return this.read('', opts);
  }

  portfolio(opts?: ScopeOpts): Promise<DashboardOut> {
    return this.read('/portfolio', opts);
  }

  generations(opts?: ScopeOpts): Promise<ZooGenerationsOut> {
    return this.read('/generations', opts);
  }

  generationDetail(gen: string, opts?: ScopeOpts): Promise<ZooGenerationDetailOut> {
    return this.read('/generations/' + segment(gen), opts);
  }

  specimen(id: string, opts?: ScopeOpts): Promise<ZooSpecimenOut> {
    return this.read('/specimens/' + segment(id), opts);
  }

  ancestors(id: string, opts?: ScopeOpts): Promise<ZooAncestorsOut> {
    return this.read('/specimens/' + segment(id) + '/ancestors', opts);
  }

  descendants(id: string, opts?: ScopeOpts & { relation?: string }): Promise<ZooDescendantsOut> {
    return this.read('/specimens/' + segment(id) + '/descendants', opts, { relation: opts?.relation });
  }

  gates(id: string, opts?: ScopeOpts): Promise<ModelDetailOut> {
    return this.read('/models/' + segment(id) + '/gates', opts);
  }

  /** Set workflow state or blockers. Certification is derived by the server. */
  updateModel(id: string, body: ZooStatusUpdateIn): Promise<ModelDetailOut> {
    return this.post('/models/' + segment(id) + '/status', body);
  }

  /** Submit gate observations for one artifact. Inspect the returned verification state. */
  updateGate(id: string, body: ZooGateUpdateIn): Promise<ModelDetailOut> {
    return this.post('/models/' + segment(id) + '/gates', body);
  }

  createUpdate(body: ZooUpdatePostIn): Promise<ZooUpdateEntry> {
    return this.post('/updates', { ...body, visibility: body.visibility ?? 'private' });
  }

  revisions(opts?: { model?: string; page?: number; org?: string }): Promise<RevisionsOut> {
    return this.read('/revisions', opts, { model: opts?.model, page: opts?.page });
  }

  /** Link evidence to a private revision without initiating training or publication. */
  addRevision(body: RevisionIn): Promise<Revision> {
    return this.post('/revisions', { ...body, visibility: 'private' });
  }

  /** GET /v1/zoo/overview */
  async overview(opts?: ScopeOpts): Promise<OverviewOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/overview', {
      query: scopeQuery(opts),
    });
    return value(reply, asTyped<OverviewOut>);
  }

  /** GET /v1/zoo/families */
  async families(opts?: FamiliesOpts): Promise<FamiliesOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/families', {
      query: {
        ...scopeQuery(opts),
        species: opts?.species,
        family: opts?.family,
        q: opts?.q,
      },
    });
    return value(reply, asTyped<FamiliesOut>);
  }

  /** GET /v1/zoo/families/:family */
  async family(family: string, opts?: ScopeOpts): Promise<FamilyDetailOut> {
    const reply = await this.transport.call(
      'GET',
      `/v1/zoo/families/${segment(family)}`,
      { query: scopeQuery(opts) },
    );
    return value(reply, (body) => checkRecent(asTyped<FamilyDetailOut>(body), expectedScope(opts)));
  }

  /** GET /v1/zoo/families/:family/generations/:gen */
  async generation(family: string, gen: string, opts?: ScopeOpts & { track?: string }): Promise<GenerationDetailOut> {
    const reply = await this.transport.call(
      'GET',
      `/v1/zoo/families/${segment(family)}/generations/${segment(gen)}`,
      { query: { ...scopeQuery(opts), track: opts?.track } },
    );
    return value(reply, (body) => checkRecent(asTyped<GenerationDetailOut>(body), expectedScope(opts)));
  }

  /** PUT /v1/zoo/families/:family/generations/:gen */
  async updateGeneration(
    family: string,
    gen: string,
    body: UpdateGenerationBody,
  ): Promise<GenerationDetailOut> {
    const reply = await this.transport.call(
      'PUT',
      `/v1/zoo/families/${segment(family)}/generations/${segment(gen)}`,
      { body },
    );
    return value(reply, (result) => checkRecent(asTyped<GenerationDetailOut>(result), 'private_included'));
  }

  /** POST /v1/zoo/families/:family/generations/:gen/updates */
  async postUpdate(family: string, gen: string, body: PostUpdateBody): Promise<PostUpdateOut> {
    const reply = await this.transport.call(
      'POST',
      `/v1/zoo/families/${segment(family)}/generations/${segment(gen)}/updates`,
      { body },
    );
    return value(reply, asTyped<PostUpdateOut>);
  }

  /** POST /v1/zoo/families/:family/generations/:gen/claim */
  async claim(family: string, gen: string, body: ClaimLeaseBody = {}): Promise<LeaseOut> {
    const reply = await this.transport.call(
      'POST',
      `/v1/zoo/families/${encodeURIComponent(family)}/generations/${encodeURIComponent(gen)}/claim`,
      { body },
    );
    return value(reply, asTyped<LeaseOut>);
  }

  /** POST /v1/zoo/families/:family/generations/:gen/renew */
  async renew(family: string, gen: string, body: RenewLeaseBody): Promise<LeaseOut> {
    const reply = await this.transport.call(
      'POST',
      `/v1/zoo/families/${encodeURIComponent(family)}/generations/${encodeURIComponent(gen)}/renew`,
      { body },
    );
    return value(reply, asTyped<LeaseOut>);
  }

  /** POST /v1/zoo/families/:family/generations/:gen/release */
  async release(family: string, gen: string, body: ReleaseLeaseBody = {}): Promise<LeaseOut> {
    const reply = await this.transport.call(
      'POST',
      `/v1/zoo/families/${encodeURIComponent(family)}/generations/${encodeURIComponent(gen)}/release`,
      { body },
    );
    return value(reply, asTyped<LeaseOut>);
  }

  /** GET /v1/zoo/release-index */
  async releaseIndex(opts?: ReleaseIndexOpts): Promise<ReleaseIndexOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/release-index', {
      query: {
        ...scopeQuery(opts),
        species: opts?.species,
        family: opts?.family,
        status: opts?.status,
        confirmed: opts?.confirmed,
      },
    });
    return value(reply, asTyped<ReleaseIndexOut>);
  }

  /** POST /v1/zoo/families/:family/generations/:gen/audits */
  async recordAudit(
    family: string,
    gen: string,
    body: RecordAuditBody,
  ): Promise<WeightAuditOut> {
    const reply = await this.transport.call(
      'POST',
      `/v1/zoo/families/${encodeURIComponent(family)}/generations/${encodeURIComponent(gen)}/audits`,
      { body },
    );
    return value(reply, asTyped<WeightAuditOut>);
  }

  /** POST /v1/zoo/families/:family/generations/:gen/confirm */
  async confirmAudit(
    family: string,
    gen: string,
    body: ConfirmAuditBody,
  ): Promise<WeightAuditOut> {
    const reply = await this.transport.call(
      'POST',
      `/v1/zoo/families/${encodeURIComponent(family)}/generations/${encodeURIComponent(gen)}/confirm`,
      { body },
    );
    return value(reply, asTyped<WeightAuditOut>);
  }

  /** GET /v1/zoo/updates */
  async updates(opts?: UpdatesOpts): Promise<UpdatesOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/updates', {
      query: {
        ...scopeQuery(opts),
        species: opts?.species,
        family: opts?.family,
        generation: opts?.generation,
        kind: opts?.kind,
        limit: opts?.limit,
      },
    });
    return value(reply, asTyped<UpdatesOut>);
  }

  /** GET /v1/zoo/models */
  async models(opts?: ModelsOpts): Promise<ModelsOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/models', {
      query: {
        ...scopeQuery(opts),
        family: opts?.family,
        tier: opts?.tier,
        status: opts?.status,
        q: opts?.q,
      },
    });
    return value(reply, asTyped<ModelsOut>);
  }

  /** GET /v1/zoo/models/:id */
  async model(id: string, opts?: ScopeOpts): Promise<ModelDetailOut> {
    const reply = await this.transport.call('GET', `/v1/zoo/models/${segment(id)}`, {
      query: scopeQuery(opts),
    });
    return value(reply, asTyped<ModelDetailOut>);
  }

  private async index(path: string, opts?: IndexOpts, filters?: Query): Promise<IndexOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/' + path, {
      query: {
        ...scopeQuery(opts),
        ...filters,
        history: opts?.history,
        status: opts?.status,
        since: opts?.since,
        model: opts?.model,
        models: opts?.models,
        view: opts?.view,
        benchmark: opts?.benchmark,
        domain: opts?.domain,
        track: opts?.track,
        metric: opts?.metric,
        axis: opts?.axis,
        limit: opts?.limit,
        cursor: opts?.cursor,
      },
    });
    return value(reply, (body) => {
      const page = asTyped<IndexOut>(body);
      const scope = path === 'fleet' && opts?.includePrivate !== false ? 'private_included' : expectedScope(opts);
      if (path !== 'fleet' && ('agents' in page || 'leases' in page || 'alerts' in page || 'summary' in page)) {
        throw new Fault(502, 'invalid_response', 'Unexpected fleet data in Zoo index', '');
      }
      if (page.visibility !== scope || 'candidate_id' in page || !page.sources?.research || !Array.isArray(page.data) ||
          !Number.isSafeInteger(page.total) || page.total < page.data.length) {
        throw new Fault(502, 'invalid_response', 'Incomplete Zoo index', '');
      }
      for (const item of page.data) {
        if (!item?.id || !item.kind || !item.source) {
          throw new Fault(502, 'invalid_response', 'Missing Zoo evidence identity', '');
        }
        checkCandidate(item, page.visibility, path);
        if (page.visibility === 'public' && (item.attribution || item.worker || item.job)) {
          throw new Fault(502, 'invalid_response', 'Unexpected private Zoo data', '');
        }
      }
      return page;
    });
  }

  hypotheses(opts?: IndexOpts): Promise<IndexOut> {
    return this.index('hypotheses', opts);
  }

  experiments(opts?: IndexOpts): Promise<IndexOut> {
    return this.index('experiments', opts);
  }

  evaluations(opts?: IndexOpts): Promise<IndexOut> {
    return this.index('evaluations', opts);
  }

  benchmarks(opts?: IndexOpts): Promise<IndexOut> {
    return this.index('benchmarks', opts);
  }

  papers(opts?: IndexOpts): Promise<IndexOut> {
    return this.index('papers', opts);
  }

  claims(opts?: IndexOpts): Promise<IndexOut> {
    return this.index('claims', opts);
  }

  replications(opts?: IndexOpts): Promise<IndexOut> {
    return this.index('replications', opts);
  }

  /** Private IAM session reports. includePrivate=true adds managed execution evidence. */
  async fleet(opts?: FleetOpts): Promise<FleetOut> {
    const page = await this.index('fleet', opts, {
      target_model: opts?.targetModel,
      machine_id: opts?.machineId,
      phase: opts?.phase,
    }) as FleetOut;
    if (page.visibility !== 'private_included' || !page.org || (opts?.org && page.org !== opts.org) ||
        !page.generated_at || !page.summary || !Array.isArray(page.agents) || !Array.isArray(page.alerts) ||
        !page.agents.every(declared) || (!opts?.includePrivate && page.total !== 0)) {
      throw new Fault(502, 'invalid_response', 'Unexpected Zoo fleet projection', '');
    }
    return page;
  }

  /** Record a personal session declaration, separate from queue evidence. */
  async heartbeat(body: AgentHeartbeatIn): Promise<AgentHeartbeatOut> {
    agentID(body.agent_id);
    if (!body.target_model?.trim() && !body.phase?.trim()) throw new TypeError('Supply a target model or phase');
    const {
      agent_id, org, agent_llm, agent_harness, session_name, machine_id, hardware_class, gpu_backend,
      target_model, study_id, phase, step_current, step_total, last_metric, job_id, eta, status, ttl_seconds,
    } = body;
    const out = await this.post<AgentHeartbeatOut>('/agents/heartbeat', {
      agent_id, org, agent_llm, agent_harness, session_name, machine_id, hardware_class, gpu_backend,
      target_model, study_id, phase, step_current, step_total, last_metric, job_id, eta, status, ttl_seconds,
    });
    if (out.visibility !== 'private_included' || !declared(out.agent) || out.agent.agent_id !== agent_id) {
      throw new Fault(502, 'invalid_response', 'Invalid Zoo heartbeat acknowledgement', '');
    }
    return out;
  }

  /** Deregister this IAM subject's declaration. Managed jobs continue independently. */
  async deleteAgent(agent: string, org?: string): Promise<AgentDeleteOut> {
    const reply = await this.transport.call('DELETE', '/v1/zoo/agents/' + agentID(agent), { query: { org } });
    const out = value(reply, asTyped<AgentDeleteOut>);
    if (!out.deleted || out.agent_id !== agent || out.status !== 'completed') {
      throw new Fault(502, 'invalid_response', 'Invalid Zoo deletion acknowledgement', '');
    }
    return out;
  }

  /** Read the paired release digest currently eligible for editorial review. */
  async publicationEligibility(id: string): Promise<string> {
    const subject = reviewedSubject(await this.model(id, { includePrivate: true }), id);
    if (!subject) throw new Fault(409, 'review_required', 'No current private approval for this paired release', '');
    return subject;
  }

  /** Publish the explicitly reviewed digest. The server verifies the current evidence. */
  async publish(id: string, body: ZooPublishUpdateIn): Promise<ModelDetailOut> {
    const subject = digest(body.subject_digest);
    const { published_summary, publish_gate_receipts } = body;
    if ((published_summary !== undefined && typeof published_summary !== 'string') ||
        (publish_gate_receipts !== undefined && typeof publish_gate_receipts !== 'boolean') ||
        (body.published_claims !== undefined && !Array.isArray(body.published_claims))) {
      throw new TypeError('Invalid publication decision');
    }
    if (published_summary == null && publish_gate_receipts == null && body.published_claims == null) {
      throw new TypeError('Expected an explicit publication decision');
    }
    if ((body.published_claims?.length ?? 0) > 32) throw new TypeError('Too many claims');
    const published_claims = body.published_claims?.map(({ id, label, value, track, methodology, receipt_ref }) => {
      if (id !== undefined && digest(id) !== id) throw new TypeError('Invalid claim ID');
      if (![label, value, track, methodology].every((v) => typeof v === 'string' && v.length)) {
        throw new TypeError('Incomplete claim evidence');
      }
      return { id, label, value, track, methodology, receipt_ref: digest(receipt_ref) };
    });
    const request = { subject_digest: subject, published_summary, published_claims, publish_gate_receipts };
    if (await this.publicationEligibility(id) !== subject) {
      throw new Fault(409, 'review_required', 'Release changed since review', '');
    }
    const out = await this.post<ModelDetailOut>('/models/' + segment(id) + '/publish', request);
    if (!publicationMatches(out, id, request)) {
      throw new Fault(502, 'invalid_response', 'Zoo publication mismatch. Read the model before retrying', '');
    }
    return out;
  }

  /** Withdraw one claim by ID or explicitly pass "all" for the entire publication. */
  async retract(id: string, claim: string): Promise<ModelDetailOut> {
    if (claim !== 'all' && !/^[a-f0-9]{64}$/.test(claim)) throw new TypeError('Invalid claim ID');
    const path = '/v1/zoo/models/' + segment(id) + '/publish/' + segment(claim);
    const out = value(await this.transport.call('DELETE', path), asTyped<ModelDetailOut>);
    if (out.visibility !== 'private_included' || out.model?.id !== id.toLowerCase() ||
        out.model.publication?.subject_digest ||
        out.model.publication?.published_claims?.some((c) => claim === 'all' || c.id === claim)) {
      throw new Fault(502, 'invalid_response', 'Invalid Zoo withdrawal acknowledgement', '');
    }
    return out;
  }

  optimizations(opts?: IndexOpts): Promise<IndexOut> {
    return this.index('optimizations', opts);
  }

  releases(opts?: IndexOpts): Promise<IndexOut> {
    return this.index('releases', opts);
  }

  receipts(opts?: IndexOpts): Promise<IndexOut> {
    return this.index('receipts', opts);
  }

  network(opts?: IndexOpts): Promise<IndexOut> {
    return this.index('network', opts);
  }

  contributions(opts?: IndexOpts): Promise<IndexOut> {
    return this.index('contributions', opts);
  }

  challenges(opts?: IndexOpts): Promise<IndexOut> {
    return this.index('challenges', opts);
  }

  verifications(opts?: IndexOpts): Promise<IndexOut> {
    return this.index('verifications', opts);
  }

  rewards(opts?: IndexOpts): Promise<IndexOut> {
    return this.index('rewards', opts);
  }

  artifacts(id: string, opts?: ScopeOpts): Promise<IndexOut> {
    return this.index(`models/${segment(id)}/artifacts`, opts);
  }

  lineage(id: string, opts?: ScopeOpts): Promise<IndexOut> {
    return this.index(`models/${segment(id)}/lineage`, opts);
  }

  /** GET /v1/zoo/runs */
  async runs(opts?: RunsOpts): Promise<RunsOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/runs', {
      query: {
        ...scopeQuery(opts),
        study: opts?.study,
        exact_model: opts?.exactModel,
        system: opts?.system,
        model: opts?.model ?? opts?.system,
        domain: opts?.domain,
        benchmark: opts?.benchmark,
        scientist: opts?.scientist,
        outcome: opts?.outcome,
        q: opts?.q,
        limit: opts?.limit,
        cursor: opts?.cursor,
      },
    });
    return value(reply, (body) => {
      const page = asTyped<RunsOut>(body);
      if (page.visibility !== expectedScope(opts) || !Array.isArray(page.data) ||
          !Number.isSafeInteger(page.total) || page.total < page.data.length || 'candidate_id' in page) {
        throw new Fault(502, 'invalid_response', 'Invalid Zoo run page', '');
      }
      for (const run of page.data) checkRun(run, page.visibility);
      return page;
    });
  }

  /** GET /v1/zoo/datasets */
  async datasets(opts?: DatasetsOpts): Promise<DatasetsOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/datasets', {
      query: {
        ...scopeQuery(opts),
        domain: opts?.domain,
        q: opts?.q,
      },
    });
    return value(reply, asTyped<DatasetsOut>);
  }

  /** GET /v1/zoo/commons */
  async commons(opts?: CommonsOpts): Promise<CommonsOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/commons', {
      query: {
        ...scopeQuery(opts),
        kind: opts?.kind,
        scope: opts?.scope,
        compatible_model: opts?.compatibleModel,
        q: opts?.q,
      },
    });
    return value(reply, asTyped<CommonsOut>);
  }

  /** GET /v1/zoo/commons/:id */
  async commonsArtifact(id: string, opts?: ScopeOpts): Promise<CommonsArtifact> {
    const reply = await this.transport.call('GET', `/v1/zoo/commons/${segment(id)}`, {
      query: scopeQuery(opts),
    });
    return value(reply, asTyped<CommonsArtifact>);
  }

  /** GET /v1/zoo/memory-banks */
  async memoryBanks(opts?: MemoryBanksOpts): Promise<MemoryBanksOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/memory-banks', {
      query: {
        ...scopeQuery(opts),
        kind: opts?.kind,
        scope: opts?.scope,
        compatible_model: opts?.compatibleModel,
        q: opts?.q,
      },
    });
    return value(reply, asTyped<MemoryBanksOut>);
  }

  /** GET /v1/zoo/memory-banks/:id */
  async memoryBank(id: string, opts?: ScopeOpts): Promise<MemoryBank> {
    const reply = await this.transport.call(
      'GET',
      `/v1/zoo/memory-banks/${segment(id)}`,
      { query: scopeQuery(opts) },
    );
    return value(reply, asTyped<MemoryBank>);
  }

  /** GET /v1/zoo/federated */
  async federated(opts?: ScopeOpts): Promise<FederatedOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/federated', {
      query: scopeQuery(opts),
    });
    return value(reply, asTyped<FederatedOut>);
  }

  /** GET /v1/zoo/chain */
  async chain(): Promise<ChainOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/chain');
    return value(reply, asTyped<ChainOut>);
  }

  /** GET /v1/zoo/health */
  async health(): Promise<HealthOut> {
    const reply = await this.transport.call('GET', '/v1/zoo/health');
    return value(reply, asTyped<HealthOut>);
  }

  /**
   * Event-driven SSE stream reading `GET /v1/zoo/stream` (zero polling).
   * After the initial snapshot, events invalidate an authorized view.
   * Fetch the current report before acting on any lease or audit change.
   */
  async *stream(opts?: StreamOpts): AsyncGenerator<ZooStreamEvent, void, unknown> {
    const res = await this.transport.stream(
      '/v1/zoo/stream',
      {
        ...scopeQuery(opts),
        mode: opts?.mode,
        species: opts?.species,
        family: opts?.family,
      },
      opts?.signal,
    );
    if (!res.ok) {
      const request = res.headers.get('x-request-id') ?? '';
      let detail = `HTTP ${res.status}`;
      let code = '';
      try {
        const text = await res.text();
        if (text) {
          try {
            const parsed = JSON.parse(text) as { code?: string; error?: string; detail?: string; message?: string };
            code = parsed.code ?? parsed.error ?? '';
            detail = parsed.detail ?? parsed.message ?? text;
          } catch {
            detail = text;
          }
        }
      } catch {
        // Keep HTTP status fallback.
      }
      throw new Fault(res.status, code, detail, request);
    }
    if (res.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'text/event-stream') {
      await res.body?.cancel();
      throw new Fault(502, 'invalid_response', 'Expected a Zoo event stream', '');
    }
    yield* parseSSEStream(res);
  }

  /** Server-provided dashboard for this API host, including self-hosted deployments. */
  dashboardUrl(): string {
    return `${this.transport.base}/v1/zoo/dashboard`;
  }
}
