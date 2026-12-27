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
  void client.zoo.dashboardUrl();
  for await (const ev of client.zoo.stream({ species: 'zen' })) {
    void ev.event;
    break;
  }
}
void six();
