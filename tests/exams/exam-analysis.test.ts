import { describe, expect, it } from "vitest";
import { addDays } from "../../src/core/clock";
import { ANALYSIS_END, ANALYSIS_HEADING, appendEmbeds, descriptionOf, embedsOf, splitAnalysis, withAnalysis, withDescription } from "../../src/core/events";
import {
  addSkillLines,
  analysisMarkdown,
  applyExamAnalysis,
  calibration,
  examTaskId,
  fitSize,
  loggedStats,
  mapExamTasks,
  mapQuestions,
  normLabel,
  pageLimitWarning,
  profileText,
  readAnalysis,
  readProfile,
  runExamAnalysis,
  statScores,
  type ApplyDeps,
  type ExamRun,
} from "../../src/core/exams";
import { replayLog } from "../../src/core/fsrs/model";
import type { LogEvent, LogEventInput } from "../../src/core/model/log";
import type { AtomicStat } from "../../src/core/model/stat";
import type { Task } from "../../src/core/model/task";
import type { ExamAnalysisResponse } from "../../src/core/prompts/exam-analysis";
import { planDaily } from "../../src/core/session/planner";
import { planFocus } from "../../src/core/session/extras";
import { planTestPrep } from "../../src/core/session/testprep";
import { MemoryStorage } from "../../src/core/storage/memory";
import { TaskBank } from "../../src/core/tasks/bank";
import { selectTasks } from "../../src/core/tasks/select";
import { buildGeneratePrompt } from "../../src/core/tasks/ai";
import recorded from "../fixtures/exams/uebungs-lk-foto.json";
import { dsTool, mockTransport, setup } from "../ai/helpers";
import { mc, settings, stat } from "../session/helpers";

const RES: ExamAnalysisResponse = {
  legibility: "partial",
  legibilityNote: "Punkte lesbar, Handschrift teilweise.",
  questions: [
    { label: "1a", summary: "Grenzwert berechnen", got: 4, max: 4, comment: null, operator: "Berechne", stats: ["s1"] },
    { label: "Aufgabe 1 b)", summary: "Polstelle untersuchen", got: 1, max: 6, comment: "Vorzeichen!", operator: "Untersuche", stats: ["s2"] },
    { label: "2", summary: "Asymptote", got: 2, max: 5, comment: null, operator: "Begründe", stats: [] },
  ],
  skills: [{ id: "k1", text: "Kann Vorzeichen beim Umformen sicher behalten", questions: ["1b"] }],
  tasks: [
    { question: "1b", exam_question: "Untersuche $f(x)=\\frac{1}{x-2}$ an der Polstelle: Welcher Wert ist die Polstelle?", type: "numeric", level: 2, stats: ["s2", "k1"], seconds: 180, answers: [2], tolerance: 0 },
    { question: "1a", exam_question: "Keine verlorenen Punkte?", type: "numeric", level: 2, stats: ["s1"], seconds: 60, answers: [1], tolerance: 0 },
    { question: "2", exam_question: "Kaputt", type: "short", level: 2, stats: ["unknown"], seconds: 60 },
  ],
  questionTypes: ["Grenzwert berechnen", "Polstellen"],
};

const IDS = new Map([["s1", "st1"], ["s2", "st2"], ["k1", "skill1"]]);
const EVENT = { id: "2026-10-20 Mathe", path: "Studied.u/Events/2026-10-20 Mathe.md", date: "2026-10-20", subject: "mathe", subjectName: "Mathe LK" };
const runOf = (value = RES): ExamRun => ({ value, ids: new Map([["s1", "st1"], ["s2", "st2"]]), provider: "deepseek", costUsd: 0.001, usages: [], calls: 1, warnings: [] });

function deps() {
  const storage = new MemoryStorage();
  const logged: LogEventInput[] = [];
  const bank = new TaskBank(storage, "dev1");
  const notes = new Map<string, string>();
  const skills: AtomicStat[] = [];
  const d: ApplyDeps = {
    storage,
    log: { append: async (e) => void logged.push(e) },
    bank,
    addSkills: async (items) =>
      items.map((it) => {
        const known = skills.find((s) => s.text === it.text);
        if (known) return known;
        const s = { id: `skill${skills.length + 1}`, anchor: "su-skill1", file: "Studied.u/Skills.md", text: it.text, kind: "skill", tier: "core", sourceHash: "h", status: "active", created: "t", subject: it.subject } as AtomicStat;
        skills.push(s);
        return s;
      }),
    writeNote: async (id, s) => void notes.set(id, s),
    now: () => "2026-10-30T10:00:00.000Z",
  };
  return { d, storage, logged, bank, notes, skills };
}

const applyInput = (events: LogEvent[] = [], run = runOf()) => ({ event: EVENT, run, pages: 2, stats: [{ id: "st1", text: "Grenzwerte" }, { id: "st2", text: "Polstellen" }], events, dayStart: "04:00" });
const asEvents = (l: LogEventInput[]) => l.map((e) => ({ ...e, t: "2026-10-30T10:00:00.000Z" })) as LogEvent[];

describe("exam analysis, pure parts", () => {
  it("fits images without upscaling and warns past the page limit", () => {
    expect(fitSize(2800, 1400, 1400)).toMatchObject({ width: 1400, height: 700 });
    expect(fitSize(800, 600, 1400)).toMatchObject({ width: 800, height: 600, scale: 1 });
    expect(pageLimitWarning(8)).toBeNull();
    expect(pageLimitWarning(12)).toContain("first 8 of 12");
  });

  it("scores stats over all their questions, clamps a misread got, skips questions without points", () => {
    expect(
      statScores([
        { label: "1", summary: "", got: 2, max: 4, comment: null, operator: null, statIds: ["a", "b"] },
        { label: "2", summary: "", got: 9, max: 4, comment: null, operator: null, statIds: ["a"] },
        { label: "3", summary: "", got: null, max: 4, comment: null, operator: null, statIds: ["c"] },
      ]),
    ).toEqual({ a: 0.75, b: 0.5 });
  });

  it("maps skill temp ids onto their questions, whatever the label spelling", () => {
    const q = mapQuestions(RES, IDS);
    expect(q[1]).toMatchObject({ label: "Aufgabe 1 b)", statIds: ["st2", "skill1"] });
    expect(normLabel("Aufgabe 1 b)")).toBe("1b");
  });

  it("keeps tasks only for lost points with known stats; ids are stable per exam and question", () => {
    const q = mapQuestions(RES, IDS);
    const { tasks, rejected } = mapExamTasks(RES, q, IDS, { examId: "E" });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ id: examTaskId("E", "1 b"), source: "exam", level: 2, origin: { examId: "E" }, statIds: ["st2", "skill1"], type: "numeric" });
    expect(rejected).toHaveLength(2);
  });

  it("note section: replaced on re-run, keeps later embeds, hidden from the description", () => {
    const base = "Beschreibung\n\n![[a.pdf]]\n";
    const one = withAnalysis(base, `${ANALYSIS_HEADING}\n\nerste`);
    const later = appendEmbeds(one, ["b.png"]);
    const two = withAnalysis(later, `${ANALYSIS_HEADING}\n\nzweite`);
    expect(two).not.toContain("erste");
    expect(embedsOf(two)).toEqual(["a.pdf", "b.png"]);
    expect(two.trim().endsWith(`zweite\n${ANALYSIS_END}`)).toBe(true);
    expect(descriptionOf(two)).toBe("Beschreibung");
    expect(splitAnalysis(two).section).toContain("zweite");
    expect(withDescription(two, "Neu")).toContain("zweite");
  });

  it("Skills.md: one section per subject, new lines at its end", () => {
    let t = addSkillLines("", "Mathe LK", [{ text: "Kann A", anchor: "su-aaaaaa" }]);
    t = addSkillLines(t, "Physik", [{ text: "Kann B", anchor: "su-bbbbbb" }]);
    t = addSkillLines(t, "Mathe LK", [{ text: "Kann C", anchor: "su-cccccc" }]);
    expect(t.indexOf("Kann C")).toBeLessThan(t.indexOf("## Physik"));
    expect(t).toContain("- Kann A ^su-aaaaaa\n- Kann C ^su-cccccc\n");
  });

  it("calibration lists only stats that looked known and failed", () => {
    const c = calibration({ a: 0.2, b: 0.9, c: 0.1 }, (id) => ({ a: 0.8, b: 0.9, c: 0.1 })[id] ?? null, (id) => id);
    expect(c.map((x) => x.statId)).toEqual(["a"]);
  });
});

describe("exam analysis, router", () => {
  const response = { legibility: "good", legibilityNote: "gut", questions: [], skills: [], tasks: [], questionTypes: [] };
  const input = { examId: "E", title: "Mathe", date: "2026-10-20", subjectId: "mathe", subjectName: "Mathe LK", stats: [{ id: "st1", text: "Grenzwerte", kind: "formel" as const }], images: [{ mimeType: "image/png", data: "AAAA" }] };

  it("sends the images in one strict job and reports the cost", async () => {
    const { router, requests } = setup({ deepseek: [dsTool({ status: "ok", result: response, reason: null })] });
    const run = await runExamAnalysis(router, input);
    expect(run.provider).toBe("deepseek");
    expect(requests).toHaveLength(1);
    const content = JSON.stringify(requests[0]!.json.messages);
    expect(content).toContain("data:image/png;base64,AAAA");
    expect(content).toContain("[s1] Grenzwerte");
    expect(run.costUsd).toBeGreaterThan(0);
  });

  it("a trigger word in DeepSeek's answer means Gemini does it again; without Gemini no tasks", async () => {
    const hit = { ...response, questions: [{ label: "1", summary: "Tiananmen", stats: [] }], tasks: [{ question: "1", exam_question: "x", type: "short", level: 2, stats: ["s1"], seconds: 60 }] };
    const { router, requests } = setup({ deepseek: [dsTool({ status: "ok", result: hit, reason: null })], gemini: ["network"] });
    const run = await runExamAnalysis(router, input);
    expect(requests.length).toBeGreaterThan(1);
    expect(run.value.tasks).toEqual([]);
    expect(run.warnings[0]).toContain("Gemini");
  });
});

describe("applyExamAnalysis", () => {
  it("logs evidence, adds tasks, skill, profile, note; FSRS sees the lost points", async () => {
    const { d, storage, logged, bank, notes, skills } = deps();
    const r = await applyExamAnalysis(d, applyInput());
    expect(logged.filter((e) => e.ev === "exam_result")).toHaveLength(1);
    const ev = logged[0] as Extract<LogEvent, { ev: "exam_result" }>;
    expect(ev.stats).toEqual({ skill1: 0.167, st1: 1, st2: 0.167 });
    const snap = replayLog(asEvents(logged));
    expect(snap.states.get("st2")?.lastRating).toBe(1);
    expect(snap.states.get("st1")?.lastRating).toBe(3);
    expect(skills).toHaveLength(1);
    const tasks = (await bank.load("mathe")).tasks;
    expect(tasks.map((t) => t.source)).toEqual(["exam"]);
    expect(notes.get(EVENT.id)).toContain("## Analyse");
    expect(notes.get(EVENT.id)).toContain("1/6");
    expect(r.unmapped).toEqual(["2"]);
    const profile = await readProfile(storage, "mathe");
    expect(profile?.exams[EVENT.id]?.operators).toEqual(["Berechne", "Untersuche", "Begründe"]);
    expect(profileText(profile)).toContain("Polstellen");
    expect((await readAnalysis(storage, EVENT.id))?.logged).toEqual(["skill1", "st1", "st2"]);
  });

  it("a re-run neither doubles results nor tasks; a dropped task is disabled", async () => {
    const { d, logged, bank, skills } = deps();
    await applyExamAnalysis(d, applyInput());
    const first = (await bank.load("mathe")).tasks.map((t) => t.id);
    await applyExamAnalysis(d, applyInput(asEvents(logged)));
    expect(logged.filter((e) => e.ev === "exam_result")).toHaveLength(1);
    expect((await bank.load("mathe")).tasks.map((t) => t.id)).toEqual(first);
    expect(skills).toHaveLength(1);
    await applyExamAnalysis(d, applyInput(asEvents(logged), runOf({ ...RES, tasks: [] })));
    expect(logged.filter((e) => e.ev === "exam_result")).toHaveLength(1);
    expect(logged.filter((e) => e.ev === "flag_task").map((e) => (e as { task: string }).task)).toEqual(first);
  });

  it("a re-run that words its skills differently creates no new ones", async () => {
    const { d, logged, skills } = deps();
    const r = await applyExamAnalysis(d, applyInput());
    const reworded = { ...RES, skills: [{ id: "k1", text: "Kann Vorzeichen prüfen", questions: ["1b"] }] };
    const again = await applyExamAnalysis(d, applyInput(asEvents(logged), runOf(reworded)));
    expect(skills).toHaveLength(1);
    expect(again.skills).toEqual(r.skills);
  });

  it("a stat mapped only on the re-run gets its result then", async () => {
    const { d, logged } = deps();
    await applyExamAnalysis(d, applyInput([], runOf({ ...RES, questions: [RES.questions[0]!], skills: [], tasks: [] })));
    await applyExamAnalysis(d, applyInput(asEvents(logged)));
    const results = logged.filter((e) => e.ev === "exam_result") as Extract<LogEvent, { ev: "exam_result" }>[];
    expect(results).toHaveLength(2);
    expect(Object.keys(results[1]!.stats!)).not.toContain("st1");
    expect(loggedStats(asEvents(logged), EVENT.path, null).has("st2")).toBe(true);
  });

  it("an unreadable scan saves no evidence and no tasks, and says so", async () => {
    const { d, logged, bank, storage } = deps();
    const r = await applyExamAnalysis(d, applyInput([], runOf({ ...RES, legibility: "poor" })));
    expect(logged).toEqual([]);
    expect((await bank.load("mathe")).tasks).toEqual([]);
    expect(r.warnings[0]).toContain("could not be read");
    expect(await readProfile(storage, "mathe")).toBeNull();
    expect(analysisMarkdown(r)).toContain("poor");
  });

  it("calibration uses the state before the exam, so re-runs agree", async () => {
    const { d } = deps();
    const good = (t: string): LogEvent => ({ ev: "answer", t, session: "s", task: "x", ratings: { st2: 3 }, score: 1, ms: 1000, extended: false });
    const events = ["2026-06-01", "2026-06-10", "2026-07-01", "2026-08-10", "2026-10-01"].map((day) => good(`${day}T10:00:00.000Z`));
    const r = await applyExamAnalysis(d, applyInput(events));
    expect(r.calibration.map((c) => c.statId)).toEqual(["st2"]);
    expect(r.calibration[0]!.mastery).toBeGreaterThanOrEqual(0.5);
  });
});

describe("exam tasks in sessions", () => {
  const now = new Date("2026-10-30T10:00:00Z");
  const examTask = (id: string, statIds: string[], examId = "old exam"): Task => ({ ...mc(id, statIds, 60, 2), source: "exam", origin: { examId } }) as Task;

  it("selection prefers them at any level and moves their stats first, only when asked", () => {
    const tasks = [mc("m0-a", ["a"], 30, 0), mc("m0-b", ["b"], 30, 0), examTask("ex-b", ["b"])];
    const due = [{ id: "a", mastery: 0.1, topic: null }, { id: "b", mastery: 0.1, topic: null }];
    const boosted = selectTasks(due, tasks, { now, boostExam: true, random: () => 0.5 });
    expect(boosted.picks.map((p) => p.task.id)).toEqual(["ex-b", "m0-a"]);
    expect(boosted.generate).toEqual([]);
    expect(selectTasks(due, tasks, { now, random: () => 0.5 }).picks.map((p) => p.task.id)).toEqual(["m0-a", "m0-b"]);
  });

  it("the Daily picks them; a flagged one is left out", () => {
    const stats = [stat("b", "info", 0.3, { mastery: 0.1 })];
    const input = { day: "2026-10-30", stats, tasks: { info: [mc("m0-b", ["b"], 30, 0), examTask("ex-b", ["b"])] }, settings };
    expect(planDaily(input).plan.items.map((i) => i.task)).toEqual(["ex-b"]);
    expect(planDaily({ ...input, flagged: new Set(["ex-b"]) }).plan.items.map((i) => i.task)).toEqual(["m0-b"]);
  });

  it("Focus starts with them", () => {
    const plan = planFocus({ session: { id: "f", kind: "focus", statIds: ["b"], title: "F", created: "t" } as never, day: "2026-10-30", stats: [stat("b", "info", 0.3)], tasks: [mc("m0-b", ["b"], 30, 0), examTask("ex-b", ["b"])], now });
    expect(plan.items.map((i) => i.task)).toEqual(["ex-b", "m0-b"]);
  });

  it("Test-Prep adds tasks of earlier exams in the subject, not of this exam, and only scope ones the day before", () => {
    const day = "2026-10-30";
    const exam = { id: "new exam", date: addDays(day, 3), subject: "info", scope: ["a"] };
    const stats = [stat("a", "info", 0.5, { mastery: 0.3 }), stat("x", "info", 0.5, { mastery: 0.3 })];
    const tasks = { info: [mc("m0-a", ["a"], 30, 0), mc("m2-a", ["a"], 60, 2), examTask("old-out", ["x"]), examTask("same", ["a"], "new exam")] };
    const base = { exam, stats, tasks, settings, subjectName: "Info" };
    const ids = planTestPrep({ ...base, day, started: true }).plan!.items.map((i) => i.task);
    expect(ids).toContain("old-out");
    expect(ids).not.toContain("same");
    const last = planTestPrep({ ...base, day: addDays(exam.date, -1), started: true }).plan!.items.map((i) => i.task);
    expect(last).not.toContain("old-out");
  });
});

describe("teacher profile in generate_tasks", () => {
  it("goes into the prompt only when given", () => {
    const stats = [{ stat: { id: "a", text: "x", kind: "fakt" as const, tier: "core" as const }, source: null }];
    expect(buildGeneratePrompt({ subject: "M", stats }).prompt).not.toContain("teacher's exams");
    expect(buildGeneratePrompt({ subject: "M", stats, teacherProfile: "Operatoren: Berechne." }).prompt).toContain("Operatoren: Berechne.");
  });
});


describe("recorded DeepSeek answer (scan photo, emulator 30.10.2026)", () => {
  it("applies: five questions, all points as drawn, tasks for the lost ones only", async () => {
    const rec = recorded as unknown as { raw: ExamAnalysisResponse; tempIds: Record<string, string> };
    const { d, logged, bank } = deps();
    const stats = Object.values(rec.tempIds).map((id) => ({ id, text: id }));
    const r = await applyExamAnalysis(d, { ...applyInput(), stats, run: { ...runOf(rec.raw), ids: new Map(Object.entries(rec.tempIds)) } });
    expect(r.questions.map((q) => `${q.label}:${q.got}/${q.max}`)).toEqual(["1:2/6", "2.1:3/3", "2.2:2/4", "2.3:3/7", "2.4:1/2"]);
    expect(logged.filter((e) => e.ev === "exam_result")).toHaveLength(1);
    const tasks = (await bank.load("mathe")).tasks;
    expect(tasks.length).toBe(4);
    expect(tasks.every((t) => t.source === "exam" && t.origin?.examId === EVENT.id)).toBe(true);
  });
});
