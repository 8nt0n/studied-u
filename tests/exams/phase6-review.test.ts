// Regression tests of the Phase 6 review (docs/phase6.md).
import { describe, expect, it } from "vitest";
import { ANALYSIS_END, ANALYSIS_HEADING, descriptionOf, splitAnalysis, withAnalysis, withDescription } from "../../src/core/events";
import { applyExamAnalysis, analysisMarkdown, buildExamPrompt, EXAM_MAX_STATS, examResultTime, examTaskId, readAnalysis, sameSkill, type ApplyDeps, type ExamRun } from "../../src/core/exams";
import { masteryAt, replayLog } from "../../src/core/fsrs/model";
import type { LogEvent, LogEventInput } from "../../src/core/model/log";
import type { ExamAnalysisResponse } from "../../src/core/prompts/exam-analysis";
import { MemoryStorage } from "../../src/core/storage/memory";
import { flaggedTasks, TaskBank } from "../../src/core/tasks/bank";

const TASK = { question: "1b", exam_question: "Welcher Wert ist die Polstelle von $f(x)=\\frac{1}{x-2}$?", type: "numeric", level: 2, stats: ["s2"], seconds: 180, answers: [2], tolerance: 0 } as ExamAnalysisResponse["tasks"][number];
const RES: ExamAnalysisResponse = {
  legibility: "good",
  legibilityNote: "",
  questions: [
    { label: "1a", summary: "Grenzwert", got: 4, max: 4, comment: null, operator: "Berechne", stats: ["s1"] },
    { label: "1b", summary: "Polstelle", got: 1, max: 6, comment: null, operator: "Untersuche", stats: ["s2"] },
  ],
  skills: [],
  tasks: [TASK],
  questionTypes: [],
};
const EVENT = { id: "2026-10-20 Mathe", path: "Studied.u/Events/2026-10-20 Mathe.md", date: "2026-10-20", subject: "mathe", subjectName: "Mathe LK" };
const NOW = "2026-11-05T10:00:00.000Z";
const runOf = (value: ExamAnalysisResponse = RES, warnings: string[] = []): ExamRun => ({ value, ids: new Map([["s1", "st1"], ["s2", "st2"]]), provider: "deepseek", costUsd: 0, usages: [], calls: 1, warnings });

function deps() {
  const storage = new MemoryStorage();
  const logged: LogEvent[] = [];
  const notes: string[] = [];
  const d: ApplyDeps = {
    storage,
    log: { append: async (e: LogEventInput) => void logged.push({ t: NOW, ...e } as unknown as LogEvent) },
    bank: new TaskBank(storage, "dev1"),
    addSkills: async () => [],
    writeNote: async (_id, s) => void notes.push(s),
    now: () => NOW,
  };
  const apply = (run: ExamRun = runOf()) => applyExamAnalysis(d, { event: EVENT, run, pages: 1, stats: [{ id: "st1", text: "Grenzwerte" }, { id: "st2", text: "Polstellen" }], events: [...logged], dayStart: "04:00" });
  return { d, storage, logged, notes, apply };
}

const id = examTaskId(EVENT.id, "1b");

describe("exam evidence time", () => {
  it("is stamped on the exam day, never in the future", async () => {
    const { logged, apply } = deps();
    await apply();
    const e = logged.find((x) => x.ev === "exam_result")!;
    expect(e.t.slice(0, 10)).toBe("2026-10-20");
    expect(examResultTime("2026-10-20", "04:00", "2026-10-20T06:00:00.000Z")).toBe("2026-10-20T06:00:00.000Z");
  });

  it("a Good review between exam and upload is not wiped out by the late evidence", () => {
    const ans = (t: string): LogEvent => ({ ev: "answer", t, session: "s", task: "x", ratings: { a: 3 }, score: 1, ms: 1, extended: false });
    const exam = (t: string): LogEvent => ({ ev: "exam_result", t, event: "e", stats: { a: 0.1 } });
    const at = new Date("2026-11-05T12:00:00.000Z");
    const real = replayLog([ans("2026-10-01T12:00:00.000Z"), exam("2026-10-20T10:00:00.000Z"), ans("2026-10-30T12:00:00.000Z")]).states.get("a")!;
    const late = replayLog([ans("2026-10-01T12:00:00.000Z"), ans("2026-10-30T12:00:00.000Z"), exam(NOW)]).states.get("a")!;
    expect(real.lastRating).toBe(3);
    expect(late.lastRating).toBe(1);
    expect(masteryAt(real.card, at)).toBeGreaterThan(0);
  });

  it("a second line of the same exam from another device doesn't review twice", () => {
    const line = (device: string) => ({ ev: "exam_result", t: "2026-10-20T10:00:00.000Z", event: "e", stats: { a: 0.1 }, device }) as LogEvent;
    expect(replayLog([line("a"), line("b")]).states.get("a")!.reviews).toBe(1);
  });
});

describe("exam tasks on a re-run", () => {
  const noTask = { ...RES, tasks: [] };

  it("a dropped task comes back when its question returns", async () => {
    const { logged, apply } = deps();
    await apply();
    await apply(runOf(noTask));
    expect(flaggedTasks(logged).has(id)).toBe(true);
    await apply();
    expect(flaggedTasks(logged).has(id)).toBe(false);
    await apply();
    expect(logged.filter((e) => e.ev === "flag_task")).toHaveLength(2);
  });

  it("a flag of another reason stays", async () => {
    const { logged, apply } = deps();
    await apply();
    logged.push({ ev: "flag_task", t: NOW, task: id, reason: "wrong" });
    await apply();
    expect(flaggedTasks(logged).get(id)?.reason).toBe("wrong");
  });

  it("tasks held back or rejected don't disable the old ones", async () => {
    const { logged, apply } = deps();
    await apply();
    await apply(runOf(noTask, ["Gemini could not be reached"]));
    await apply(runOf({ ...RES, tasks: [{ ...TASK, stats: ["unknown"] }] }));
    expect(flaggedTasks(logged).has(id)).toBe(false);
  });

  it("an unreadable re-run keeps the good analysis", async () => {
    const { storage, notes, logged, apply } = deps();
    await apply();
    const r = await apply(runOf({ ...RES, legibility: "poor", questions: [], tasks: [] }));
    expect(r.questions).toHaveLength(2);
    expect((await readAnalysis(storage, EVENT.id))!.legibility).toBe("good");
    expect(r.warnings.join()).toContain("kept");
    expect(notes).toHaveLength(1);
    expect(flaggedTasks(logged).size).toBe(0);
  });

  it("a failed note write leaves nothing doubled for the retry", async () => {
    const { d, logged, apply, notes } = deps();
    const write = d.writeNote;
    d.writeNote = async () => {
      throw new Error("note busy");
    };
    await expect(apply()).rejects.toThrow("note busy");
    d.writeNote = write;
    await apply();
    expect(logged.filter((e) => e.ev === "exam_result")).toHaveLength(1);
    expect(notes).toHaveLength(1);
  });

  it("evidence is not doubled when only the log has synced", async () => {
    const first = deps();
    await first.apply();
    const second = deps();
    second.logged.push(...first.logged);
    await second.apply();
    expect(second.logged.filter((e) => e.ev === "exam_result")).toHaveLength(1);
  });
});

describe("skills", () => {
  it("skill stats are listed even past the stat limit", () => {
    const stats = Array.from({ length: EXAM_MAX_STATS + 5 }, (_, i) => ({ id: `n${i}`, text: `Stat ${i}`, kind: "idea" as never }));
    const { ids } = buildExamPrompt({ examId: "e", title: "t", date: "d", subjectId: "m", subjectName: "M", images: [], stats: [...stats, { id: "k", text: "Kann rechnen", kind: "skill" }] });
    expect([...ids.values()]).toContain("k");
  });

  it("rewordings are the same skill, other skills are not", () => {
    expect(sameSkill("Kann Vorzeichen beim Umformen sicher behalten", "Kann beim Umformen die Vorzeichen sicher behalten")).toBe(true);
    expect(sameSkill("Kann Brüche sicher kürzen", "Kann Brüche sicher addieren")).toBe(false);
  });
});

describe("the note's Analyse section", () => {
  const section = (t: string) => `${ANALYSIS_HEADING}\n\n${t}`;

  it("text below the section survives a re-run", () => {
    const one = withAnalysis("Beschreibung\n", section("erste"));
    const edited = `${one}\nMeine Gedanken dazu.\n\n### Eigene Punkte\n- mehr üben\n`;
    const two = withAnalysis(edited, section("zweite"));
    expect(two).not.toContain("erste");
    expect(two).toContain("Meine Gedanken dazu.");
    expect(two).toContain("### Eigene Punkte");
    expect(withDescription(two, "Neu")).toContain("zweite");
  });

  it("a heading the user wrote himself is not replaced", () => {
    const own = `${ANALYSIS_HEADING}\nMeine eigene Fehleranalyse\n`;
    const one = withAnalysis(own, section("generiert"));
    expect(one).toContain("Meine eigene Fehleranalyse");
    expect(descriptionOf(one)).toContain("Meine eigene Fehleranalyse");
    const two = withAnalysis(one, section("neu"));
    expect(two).toContain("Meine eigene Fehleranalyse");
    expect(two).not.toContain("generiert");
    expect(splitAnalysis(two).section).toContain("neu");
  });

  it("a section from before the end marker is still recognized", () => {
    const old = `Text\n\n${ANALYSIS_HEADING}\n\n5 von 10 Punkten · 1 Seite(n)\n\n## Weiter\nbleibt\n`;
    const next = withAnalysis(old, section("neu"));
    expect(next).not.toContain("5 von 10");
    expect(next).toContain("## Weiter");
  });

  it("the generated section starts the way the old-section check expects", async () => {
    const { notes, apply } = deps();
    await apply();
    expect(notes[0]).toMatch(/^## Analyse\n\n5 von 10 Punkten/);
    expect(notes[0]).not.toContain(ANALYSIS_END);
    expect(analysisMarkdown).toBeTypeOf("function");
  });
});
