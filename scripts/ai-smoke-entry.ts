/** Bundled by scripts/ai-smoke.mjs. Keys come in as arguments and are never printed. */
import "./node-window";
import { createAiLayer } from "../src/ai/create";
import { replayTransport, type ReplayMode } from "../src/ai/replay";
import { SMOKE_JOB, type SmokeResult } from "../src/ai/smoke-job";
import { fetchTransport } from "./fetch-transport";
import { defaultSharedSettings } from "../src/core/model/settings";
import type { LogEventInput } from "../src/core/model/log";
import { FileReplayStore } from "./lib/replay-files";

export async function run(o: { deepseekKey: string; geminiKey: string; fixturesDir: string; mode: ReplayMode }) {
  const shared = defaultSharedSettings();
  const events: LogEventInput[] = [];
  let realCalls = 0;
  const counting = async (req: Parameters<typeof fetchTransport>[0]) => {
    realCalls++;
    return fetchTransport(req);
  };
  const ai = createAiLayer({
    transport: replayTransport(new FileReplayStore(o.fixturesDir), { mode: o.mode, inner: counting }),
    keys: { deepseek: () => o.deepseekKey || null, gemini: () => o.geminiKey || null },
    settings: () => ({ triggerWords: shared.triggerWords, ai: shared.ai }),
    log: (e) => void events.push(e),
  });
  const t0 = Date.now();
  const r = await ai.router.generateJSON<SmokeResult>("smoke", { system: SMOKE_JOB.system, prompt: SMOKE_JOB.prompt, schema: SMOKE_JOB.schema });
  return { result: r, events, realCalls, ms: Date.now() - t0 };
}
