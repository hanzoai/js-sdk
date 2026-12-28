// A strict-mode consumer's typecheck, not this repo's own build.
//
// `npm run typecheck` runs the root tsconfig against src/ with `rootDir`
// pointed at it; `examples` aliases `hanzoai` onto src/hanzo.ts with `paths`.
// Neither ever resolves the package the way `import ... from 'hanzoai'` in
// someone else's `strict: true` project does — through this package's own
// `exports`/`types` fields, the ones npm actually publishes. This file is
// that resolution, exercising one generated class, the hand-written `Client`,
// and the `Answer` union README documents, so a broken `.d.ts` path or a
// name the exports map stops carrying fails a typecheck instead of a build.

import {
  AiApi,
  Client,
  type zoo,
  Configuration,
  ModelCapError,
  UsageLimitError,
  readUsage,
} from 'hanzoai';

const ai = new AiApi(new Configuration({ basePath: 'https://api.hanzo.ai' }));

async function quickstart(): Promise<void> {
  const { data } = await ai.getModels();
  const models = data.data ?? [];
  console.log(`${models.length} models`);
}
void quickstart();

async function planUsage(): Promise<void> {
  try {
    const res = await ai.postChatCompletions({
      openaiChatCompletionRequest: { model: 'zen5', messages: [{ role: 'user', content: 'hi' }] },
    });
    readUsage(res.headers);
  } catch (err) {
    if (err instanceof ModelCapError) void err.fallback;
    else if (err instanceof UsageLimitError) void err.actions;
    else throw err;
  }
}
void planUsage();

const client = new Client({ id: 'cid', secret: 'csec' });

async function six(): Promise<void> {
  const left = await client.budget.left();
  void left.left;

  const a = await client.search.find('incident runbook', { limit: 5 });
  switch (a.status) {
    case 'ok':
      for (const hit of a.value.items) console.log(hit.title, hit.score);
      break;
    case 'denied':
      for (const cure of a.cures) console.log(cure.kind, cure.url);
      break;
    case 'held':
      console.log(a.id, a.clause);
      break;
  }

  const ov = await client.zoo.overview({ includePrivate: false });
  void ov.models.total;
  const fams = await client.zoo.families({ species: 'zen' });
  void fams.summary.species_total;
  const lease = await client.zoo.claim('zen', 'zen7', { holder: 'agent-1', ttl_seconds: 1800 });
  void lease.lease.fencing_token;
  const rel = await client.zoo.releaseIndex({ species: 'zen', confirmed: true });
  void rel.summary.confirmed_artifacts;
  const branch = await client.zoo.generation('zen', 'zen7', { includePrivate: true, track: 'research' });
  void branch.audits?.map((report) => [report.reported?.gates_passed, report.gates_passed, report.evidence_digest]);
  const home = await client.zoo.home();
  const dashboard = await client.zoo.portfolio();
  const view = await client.zoo.generations();
  const model = dashboard.data.find((item) => item.formats?.length);
  if (model && home.gate_specs.length && view.core.length) {
    const revision = await client.zoo.gates(model.id);
    void revision.gate_specs?.map((gate) => gate.version);
    void revision.model.formats?.map((format) => format.artifact_revision);
  }
  const jobs = await client.zoo.fleet({ includePrivate: true, history: true });
  void jobs.data.map(({ job, attribution, worker }) => [job?.claimed_worker, attribution?.candidate_id, attribution?.agent_model, worker?.task_claim_mode]);
  void jobs.agents.map(({ agent_id, agent_llm, machine_id, target_model, source }) =>
    [agent_id, agent_llm, machine_id, target_model, source]);
  const ledger = await client.zoo.experiments({ status: 'running' });
  void ledger.data.map(({ attribution }) =>
    [attribution?.candidate_id, attribution?.received_at, attribution?.agent_host, attribution?.agent_model_revision, attribution?.worker]);
  const overview = await client.zoo.overview();
  void overview.realtime?.subjects.public;
  const config: zoo.ZooRealtimeConfig = client.zoo.realtimeConfig();
  const replay: zoo.ZooReplayOut = await client.zoo.subscribeReplay({ cursor: 0 });
  void [config.wsEndpoint, replay.topic, replay.latestSeq, replay.subId];
  for await (const event of client.zoo.streamZap({ cursor: replay.latestSeq })) {
    void [event.seq, event.topic, event.event, event.visibility];
    break;
  }
  void Object.values(model?.benchmarks ?? {}).map((score) =>
    [score.track, score.cohort, score.checkpoint_sha256, score.receipt_sha256, score.baseline_run]);
  void [model?.telemetry?.run_id, model?.telemetry?.track, model?.telemetry?.measured_at];
  const runs = await client.zoo.runs({ exactModel: true, model: model?.id });
  void runs.data.map((run): `sha256:${string}` | undefined => run.attribution?.candidate_id);
  void runs.data.map((run) => run.attribution?.autonomous);
  const frontier = await client.zoo.benchmarks({ view: 'pareto', axis: 'memory' });
  void frontier.data.map((item) => item.frontier);
  void client.zoo.dashboardUrl();
  for await (const ev of client.zoo.stream({ species: 'zen', mode: 'changes' })) {
    void ev.event;
    break;
  }

  const chans = await client.post.channels();
  void chans.data;
  const updated = await client.post.update('pst_1', { content: 'updated' });
  void updated.status;

  const plgs = await client.plugins.list({ kind: 'mcp', refresh: true });
  void plgs.total;
  const called = await client.plugins.callTool('plg_1', 'search', { q: 'zen7' });
  void called.tool;

  const syncs = await client.sync.list({ refresh: true });
  void syncs.data;
  const hook = await client.sync.webhook({ kind: 'drive', provider: 'google-drive' });
  void hook.ran;

  const compiled = await client.autopilot.compile({ name: 'r1', if: {}, then: [] });
  void compiled.graph.schema;

  const jobs = await client.gpus.queue({ zoo_family: 'zen7', lineage_id: 'lin-zen7-v2g' });
  void jobs[0]?.progress?.pct;
  const rcpt = await client.gpus.dispatchResearch({
    kind: 'bench',
    repo: 'hanzoai/cli',
    command: 'cargo test',
    zoo_family: 'zen7',
    lineage_id: 'lin-zen7-v2g',
  });
  void rcpt.scheduler_id;
}
void six();

// Server-derived state must never become a writable SDK field.
type Assert<T extends true> = T;
export type NoHeartbeatProof = Assert<
  Extract<'candidate_id' | 'actor' | 'source' | 'last_heartbeat_at' | 'autonomous' | 'agent_host' | 'agent_model_revision' |
    'claimed_worker', keyof zoo.AgentHeartbeatIn> extends never ? true : false
>;
export type PublicationEligibility = Assert<
  ReturnType<zoo.Zoo['publicationEligibility']> extends Promise<string> ? true : false
>;
export type PublishRequiresReview = Assert<
  zoo.ZooPublishUpdateIn extends { subject_digest: string } ? true : false
>;
export type UnknownManagedActivity = Assert<
  null extends zoo.FamilyReadiness['active_runs'] & zoo.GlobalSpeciesSummary['active_runs'] ? true : false
>;
export type NoCertificationInput = Assert<
  'certified' extends keyof zoo.ZooGateUpdateIn | keyof zoo.ZooStatusUpdateIn ? false : true
>;
export type NoGenerationCounts = Assert<
  'bf16_gates_passed' extends keyof zoo.UpdateGenerationBody ? false : true
>;
export type ReviewRequiresDigest = Assert<
  zoo.ConfirmAuditBody extends { evidence_digest: string } ? true : false
>;
export type AuditRequiresRevision = Assert<
  zoo.RecordAuditBody extends { hf_revision: string } ? true : false
>;
export type NoAuditProofInput = Assert<
  Extract<'confirmed' | 'sha_verified' | 'certified', keyof zoo.RecordAuditBody> extends never ? true : false
>;
export type NoPublicAudit = Assert<
  'public' extends zoo.RecordAuditBody['visibility'] ? false : true
>;
export type NoPublicRevision = Assert<
  'public' extends zoo.RevisionIn['visibility'] ? false : true
>;
