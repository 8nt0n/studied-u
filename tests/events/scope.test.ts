// Scope tree helpers + the resolve_scope job. The replay fixture (tests/fixtures/ai/<hash>.json) holds a HAND-WRITTEN
// Gemini answer, not a live recording: regenerate it after changing the prompt with
//   SU_WRITE_SCOPE_FIXTURE=1 npx vitest run tests/events/scope.test.ts
// (record mode with a fake inner transport, no network call).
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAiLayer } from "../../src/ai/create";
import { replayTransport } from "../../src/ai/replay";
import type { Transport } from "../../src/core/ai/transport";
import { buildResolveScopePrompt, runResolveScope, scopeState, scopeTree, toggleScope } from "../../src/core/events";
import { defaultSharedSettings } from "../../src/core/model/settings";
import type { AtomicStat } from "../../src/core/model/stat";
import { buildOverview } from "../../src/core/stats/overview";
import type { TopicAssignment } from "../../src/core/stats/topics";
import { FileReplayStore } from "../../scripts/lib/replay-files";
import { setLang } from "../../src/core/i18n";

// The recordings were made with the German prompts, which systemIn() leaves unchanged.
beforeAll(() => setLang("de"));
afterAll(() => setLang("en"));

const FIXTURES = join(__dirname, "../fixtures/ai");

function stat(id: string, text: string, subject = "informatik"): AtomicStat {
  return { id, anchor: id, file: `${subject}/se.md`, text, kind: "fakt", tier: "core", sourceHash: "h", status: "active", created: "2026-10-01", subject, area: "se" };
}

const stats = [
  stat("sp1", "Das Spiralmodell durchläuft Zyklen mit Risikoanalyse."),
  stat("sp2", "Die vier Quadranten des Spiralmodells."),
  stat("vm1", "Das V-Modell ordnet jeder Entwicklungsphase eine Testebene zu."),
  stat("wf1", "Das Wasserfallmodell hat strikt aufeinanderfolgende Phasen."),
  stat("db1", "Ein Primärschlüssel identifiziert einen Datensatz eindeutig."),
  stat("ug1", "Software-Engineering ist ingenieurmäßige Softwareentwicklung."),
];
const at = (path: string[], area = "se"): TopicAssignment => ({ subject: "informatik", area, path });
const assignments: Record<string, TopicAssignment> = {
  sp1: at(["Vorgehensmodelle", "Spiralmodell"]),
  sp2: at(["Vorgehensmodelle", "Spiralmodell"]),
  vm1: at(["Vorgehensmodelle", "V-Modell"]),
  wf1: at(["Vorgehensmodelle", "Wasserfallmodell"]),
  db1: at(["Datenbanken"]),
};
const mastery = { get: (id: string) => (id === "sp1" ? { mastery: 0.5, due: false } : null) };
const overview = buildOverview({
  subjects: [{ id: "informatik", name: "Informatik Systeme LK", areas: [{ id: "se", name: "Software-Engineering" }] }],
  stats,
  assignments,
  mastery,
});
const tree = scopeTree(overview);

describe("scope tree", () => {
  it("one subject + one area → topics at the top, stats as leaves", () => {
    expect(tree.map((n) => n.label)).toEqual(["Datenbanken", "Vorgehensmodelle", "Ohne Thema"]);
    const vm = tree[1]!;
    expect(vm.statIds.sort()).toEqual(["sp1", "sp2", "vm1", "wf1"]);
    const spiral = vm.children.find((c) => c.label === "Spiralmodell")!;
    expect(spiral.children.map((c) => c.statId)).toEqual(["sp1", "sp2"]);
    expect(spiral.mastery).toBeCloseTo(0.25);
  });

  it("tick state and toggling", () => {
    const scope = new Set(["sp1", "sp2", "vm1"]);
    expect(scopeState(tree[1]!, scope)).toBe("some");
    expect(scopeState(tree[1]!.children[0]!, scope)).toBe("all");
    expect(scopeState(tree[0]!, scope)).toBe("none");
    expect(toggleScope(["vm1"], ["sp2", "sp1"], true)).toEqual(["sp1", "sp2", "vm1"]);
    expect(toggleScope(["sp1", "sp2", "vm1"], tree[1]!.statIds, false)).toEqual([]);
  });

  it("several subjects keep a subject level", () => {
    const two = buildOverview({
      subjects: [
        { id: "informatik", name: "Informatik", areas: [] },
        { id: "bio", name: "Bio", areas: [] },
      ],
      stats: [...stats, stat("b1", "Mitose", "bio")],
      assignments: {},
      mastery,
    });
    expect(scopeTree(two).map((n) => n.label)).toEqual(["Informatik", "Bio"]);
  });
});

const input = {
  title: "Informatik Systeme Test",
  date: "2026-10-26",
  subjectName: "Informatik Systeme LK",
  subjectId: "informatik",
  description: "Es kommt alles zum Kapitel “Software-Engineering” dran, also z.B. Spiralmodell, V-Modell, Wasserfallmodell und so",
  tree,
};

describe("resolve_scope job", () => {
  it("prompt lists the tree with temp ids", () => {
    const { prompt, ids } = buildResolveScopePrompt(input);
    expect(prompt).toContain("## Vorgehensmodelle\n### Vorgehensmodelle › Spiralmodell\n- s2: Das Spiralmodell");
    expect(ids.get("s1")).toBe("db1");
    expect(ids.size).toBe(6);
  });

  // The hand-written answer: everything under Vorgehensmodelle + the general SE stat, plus one id that doesn't exist.
  const ANSWER = { status: "ok", result: { statIds: ["s2", "s3", "s4", "s5", "s6", "s99"], note: "Alle Vorgehensmodelle und die Grundidee von Software-Engineering." }, reason: null };
  const fakeGemini: Transport = async () => ({
    status: 200,
    text: JSON.stringify({
      candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify(ANSWER) }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 420, candidatesTokenCount: 40, totalTokenCount: 460 },
      modelVersion: "gemini-3.5-flash",
    }),
  });

  it("replays the hand-made fixture through the real router", async () => {
    const shared = defaultSharedSettings();
    const write = process.env.SU_WRITE_SCOPE_FIXTURE === "1";
    const router = createAiLayer({
      transport: replayTransport(new FileReplayStore(FIXTURES), write ? { mode: "record", inner: fakeGemini } : { mode: "replay" }),
      keys: { deepseek: () => null, gemini: () => "replay" },
      settings: () => ({ triggerWords: shared.triggerWords, ai: shared.ai }),
    }).router;
    const r = await runResolveScope(router, input);
    expect(r.statIds).toEqual(["sp1", "sp2", "ug1", "vm1", "wf1"]);
    expect(r.unknown).toEqual(["s99"]);
    expect(r.result.provider).toBe("gemini");
  });
});
