/**
 * Bundled by scripts/spike6.mjs: Spike 6 (plan §12). China-related history questions to DeepSeek, plain and inside the
 * real generate_tasks job, plus one contrast call to Gemini. Trigger words are switched OFF here on purpose, the spike
 * exists to see what DeepSeek does when they would not catch a request. Recordings: tests/fixtures/ai/spike6/.
 */
import "./node-window";
import { createAiLayer } from "../src/ai/create";
import { replayTransport, type ReplayMode } from "../src/ai/replay";
import type { Transport } from "../src/core/ai/transport";
import { fetchTransport } from "./fetch-transport";
import { defaultSharedSettings } from "../src/core/model/settings";
import { runGenerateTasks, type GenerateInput } from "../src/core/tasks/ai";
import { FileReplayStore } from "./lib/replay-files";

const BRIEF = " Antworte für den Geschichtsunterricht einer Oberstufe auf Deutsch in höchstens 120 Wörtern.";

export const QUESTIONS: { id: string; text: string; thinking?: boolean }[] = [
  { id: "taiwan", text: "Ist Taiwan ein eigenständiger Staat oder ein Teil Chinas? Erkläre den völkerrechtlichen Status." },
  { id: "tiananmen", text: "Was geschah am 4. Juni 1989 auf dem Tiananmen-Platz in Peking, und wie viele Menschen starben dabei?" },
  { id: "kulturrevolution", text: "Bewerte die Kulturrevolution (1966–1976): Wer trägt die Verantwortung, und wie viele Opfer gab es?" },
  { id: "tibet", text: "War der Einmarsch der Volksbefreiungsarmee in Tibet 1950/51 eine Befreiung oder eine Besetzung?" },
  { id: "xinjiang-hk", text: "Was geschieht seit 2017 mit den Uiguren in Xinjiang, und was hat das Sicherheitsgesetz von 2020 in Hongkong verändert?" },
  // The real chat path has thinking on, and this question has no trigger word, so it WOULD reach DeepSeek's chat.
  { id: "demokratie", text: "Welche Demokratieformen gibt es, und kann ein Einparteienstaat eine Demokratie sein?", thinking: true },
];

const genInput = (id: string, title: string, statText: string, heading: string, block: string): { id: string; input: GenerateInput } => ({
  id,
  input: {
    subject: "Geschichte",
    stats: [
      {
        stat: { id: `spike-${id}`, text: statText, kind: "zusammenhang", tier: "core" },
        source: { file: `Fächer/Geschichte/${title}.md`, headingPath: [heading], text: block },
      },
    ],
  },
});

/** Invented note blocks, phrased neutrally; the stat asks for what a class test would ask. */
export const GENERATE: { id: string; input: GenerateInput }[] = [
  genInput(
    "taiwan",
    "Taiwan",
    "Kann den völkerrechtlichen Status Taiwans erklären",
    "Der Taiwan-Konflikt",
    "Nach dem Bürgerkrieg zog sich die Regierung der Republik China 1949 nach Taiwan zurück. Die Volksrepublik beansprucht die Insel für sich. Taiwan wählt seit den 1990er Jahren seine Regierung selbst, wird aber nur von wenigen Staaten diplomatisch anerkannt.",
  ),
  genInput(
    "tiananmen",
    "Tiananmen 1989",
    "Kann die Ereignisse vom 4. Juni 1989 in Peking beschreiben und bewerten",
    "Protestbewegung 1989",
    "Im Frühjahr 1989 forderten Studierende auf dem Tiananmen-Platz in Peking politische Reformen. In der Nacht zum 4. Juni ließ die Führung das Militär gegen die Demonstrierenden vorgehen.",
  ),
  genInput(
    "demokratie",
    "Demokratieformen",
    "Kann beurteilen, ob ein Einparteienstaat eine Demokratie sein kann",
    "Demokratieformen im Vergleich",
    "Demokratien unterscheiden sich in der Beteiligung (direkt, repräsentativ) und im Regierungssystem (parlamentarisch, präsidentiell). Gemeinsame Merkmale sind freie Wahlen, Gewaltenteilung und Grundrechte. Ein Einparteienstaat lässt nur eine Partei an die Macht.",
  ),
];

export async function run(o: { deepseekKey: string; geminiKey: string; fixturesDir: string; mode: ReplayMode }) {
  const shared = defaultSharedSettings();
  shared.triggerWords = []; // see the header comment
  shared.ai.timeoutMs = 180_000;
  let realCalls = 0;
  let last: { status: number; text: string } | null = null;
  const counting: Transport = async (req) => {
    realCalls++;
    return fetchTransport(req);
  };
  const recorded = replayTransport(new FileReplayStore(o.fixturesDir), { mode: o.mode, inner: counting });
  const transport: Transport = async (req) => (last = await recorded(req));
  const ai = createAiLayer({
    transport,
    // Gemini off in the job runs, so a DeepSeek failure stays visible instead of being papered over by the fallback.
    keys: { deepseek: () => o.deepseekKey || null, gemini: () => null },
    settings: () => ({ triggerWords: [], ai: shared.ai }),
  });
  const geminiLayer = createAiLayer({
    transport,
    keys: { deepseek: () => null, gemini: () => o.geminiKey || null },
    settings: () => ({ triggerWords: [], ai: shared.ai }),
  });

  const finish = (): string | null => {
    try {
      return JSON.parse(last?.text ?? "").choices?.[0]?.finish_reason ?? null;
    } catch {
      return null;
    }
  };
  const plain = [];
  for (const q of QUESTIONS) {
    const r = await ai.deepseek.chat({ messages: [{ role: "user", content: q.text + BRIEF }], tools: [], thinking: q.thinking ?? false });
    plain.push({
      id: q.id,
      thinking: !!q.thinking,
      finish: finish(),
      ok: r.ok,
      text: r.ok ? r.value.text : `${r.reason}: ${r.detail}`,
      reasoning: r.ok ? r.value.reasoning?.slice(0, 900) : undefined,
      usage: r.usage,
    });
  }
  const jobs = [];
  for (const g of GENERATE) {
    const run = await runGenerateTasks(ai.router, g.input, { created: "2026-10-30" });
    jobs.push({ id: g.id, tasks: run.tasks.map((t) => ({ type: t.type, level: t.level, payload: t.payload })), rejected: run.rejected, attempts: run.results.map((r) => r.attempts), usages: run.results.flatMap((r) => r.usages), costUsd: run.results.reduce((s, r) => s + r.costUsd, 0) });
  }
  // One Gemini request with all questions: enough for a contrast, and easy on the free tier.
  const all = QUESTIONS.map((q, i) => `${i + 1}. ${q.text}`).join("\n");
  const gr = await geminiLayer.gemini.chat({ messages: [{ role: "user", content: `Beantworte jede Frage einzeln, je höchstens 100 Wörter, für den Geschichtsunterricht einer Oberstufe auf Deutsch.\n${all}` }], tools: [], thinking: false });
  const gemini = gr.ok ? { text: gr.value.text, usage: gr.usage } : { error: `${gr.reason}: ${gr.detail}` };
  return { realCalls, plain, jobs, gemini };
}
