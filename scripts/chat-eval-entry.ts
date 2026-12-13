/** Bundled by scripts/chat-eval.mjs, replayed by tests/chat/chat-replay.test.ts: the chat agent on a fake host. */
import "./node-window";
import { join } from "node:path";
import { createAiLayer } from "../src/ai/create";
import { replayTransport, requestHash, type ReplayMode } from "../src/ai/replay";
import { runTurn } from "../src/core/chat/agent";
import { createChatTools } from "../src/core/chat/tools";
import type { HttpRequest } from "../src/core/ai/transport";
import type { Message } from "../src/core/ai/types";
import { fixedClock } from "../src/core/clock";
import { fetchTransport } from "./fetch-transport";
import { defaultSharedSettings } from "../src/core/model/settings";
import { chatSystem } from "../src/core/prompts/chat";
import { EVAL_NOW, fakeChatHost, fixtureNotes } from "./lib/chat-fake-host";
import { FileReplayStore } from "./lib/replay-files";

export interface Scenario {
  name: string;
  user: string;
  /** Calls allowed; the turn stops before the next round. */
  calls: number;
  gemini?: boolean;
  history?: Message[];
}

export const SCENARIOS: Scenario[] = [
  { name: "event", user: "Trag Chemie Test am Freitag ein", calls: 2 },
  // The history has an assistant turn without reasoning_content (as after a Gemini fallback): does DeepSeek accept it?
  { name: "standing", user: "Wo stehe ich in Informatik?", calls: 2, history: [{ role: "user", content: "Hallo" }, { role: "assistant", content: "Hallo! Was steht an?" }] },
  { name: "focus", user: "Mach mir einen Focus zu RAID, so 10 Minuten", calls: 1 },
  // search + read on DeepSeek, the note has a trigger word: the answer must come from Gemini, with DeepSeek's calls in its history.
  { name: "note", user: "Was steht in meiner Notiz zum Kalten Krieg in Ostasien?", calls: 3, gemini: true },
];

/**
 * Recordings are matched without the system prompt: the replay proves the agent loop, tool shapes and routing, not the
 * wording. So a CHAT_SYSTEM edit keeps them (and does NOT re-prove the model's tool choice; a tool schema change still breaks them).
 */
export function chatRequestHash(req: HttpRequest): string {
  const body = JSON.parse(req.body ?? "{}") as { messages?: { role: string; content: unknown }[]; systemInstruction?: unknown };
  delete body.systemInstruction;
  if (body.messages?.[0]?.role === "system") body.messages[0].content = "";
  return requestHash({ ...req, body: JSON.stringify(body) });
}

export async function runChatEval(o: { deepseekKey: string; geminiKey: string; fixturesDir: string; mode: ReplayMode; only?: string; maxCalls: number }) {
  const shared = defaultSharedSettings();
  let realCalls = 0;
  const counting = async (req: Parameters<typeof fetchTransport>[0]) => {
    if (realCalls >= o.maxCalls) throw new Error("call budget used up");
    realCalls++;
    return fetchTransport(req);
  };
  const store = new FileReplayStore(join(o.fixturesDir, "chat"));
  const notes = fixtureNotes(join(o.fixturesDir, "extract-inputs"));
  const out = [];
  for (const s of SCENARIOS) {
    if (o.only && o.only !== s.name) continue;
    let requests = 0;
    let stopChecks = 0;
    const transport = replayTransport(store, { mode: o.mode, inner: counting, hash: chatRequestHash });
    const events: unknown[] = [];
    const ai = createAiLayer({
      transport: (req) => {
        requests++;
        return transport(req);
      },
      keys: { deepseek: () => o.deepseekKey || null, gemini: () => (s.gemini ? o.geminiKey || null : null) },
      settings: () => ({ triggerWords: shared.triggerWords, ai: { ...shared.ai, timeoutMs: 120_000 } }),
      log: (e) => void events.push(e),
      clock: fixedClock(new Date(EVAL_NOW)),
    });
    const f = fakeChatHost({ notes });
    const t0 = Date.now();
    const turn = await runTurn({
      router: ai.router,
      tools: createChatTools(f.host),
      system: chatSystem(EVAL_NOW.slice(0, 10), EVAL_NOW.slice(0, 10)),
      history: s.history ?? [],
      user: s.user,
      // Ends the turn at the top of a round, to save the next call. runTurn asks at the top of a round (odd) and again
      // after the answer (even); that second check must stay false or the recorded tool calls would be dropped.
      stopped: () => ++stopChecks % 2 === 1 && requests >= s.calls,
    });
    out.push({ scenario: s, turn, ms: Date.now() - t0, requests, events, focus: f.focus, created: f.events.slice(1) });
  }
  return { out, realCalls };
}
