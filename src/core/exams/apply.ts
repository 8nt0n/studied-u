// Effects of an exam analysis (plan §7.3): skill stats, exam tasks, exam_result log events, calibration, teacher
// profile, the record behind the panel and the "## Analyse" section. Pure over the deps; safe to run again:
// per-stat results are logged once per exam, task ids are stable and tasks of an older run are disabled.

import { isoTimestamp, studyDayStart } from "../clock";
import type { Card } from "ts-fsrs";
import { masteryAt, replayLog } from "../fsrs/model";
import { rateExamScore } from "../fsrs/rating";
import type { DeviceLogEvent, LogEvent, LogEventInput } from "../model/log";
import type { AtomicStat } from "../model/stat";
import type { Task } from "../model/task";
import { ANALYSIS_HEADING } from "../events/notes";
import type { StorageAdapter } from "../storage/adapter";
import { readJson, writeJson, type JsonSpec } from "../storage/json";
import { flaggedTasks } from "../tasks/bank";
import { examTaskId, lostPoints, mapExamTasks, mapQuestions, normLabel, statScores, type ExamQuestion, type ExamRun } from "./analysis";
import { saveProfileExam } from "./profile";
import { tr } from "../i18n";

/** "The app thought you knew it": mastery on the exam day at or above this. */
export const CALIBRATION_MASTERY = 0.5;
export const ANALYSIS_FOLDER = "analysis";
/** Note of the flag on an exam task no newer run has; only these flags are taken back when the question returns. */
export const REPLACED_NOTE = "replaced by a newer exam analysis";
const POOR_RERUN = "A later scan could not be read, so this analysis was kept.";

export interface CalibrationEntry {
  statId: string;
  text: string;
  mastery: number;
  score: number;
}

export interface ExamAnalysisRecord {
  eventId: string;
  /** Stable name of the exam for task ids and the profile: the event id of the first run (the note may be renamed). */
  examKey: string;
  at: string;
  pages: number;
  provider: string;
  costUsd: number;
  legibility: "good" | "partial" | "poor";
  legibilityNote: string;
  questions: ExamQuestion[];
  scores: Record<string, number>;
  /** Stat id → text, for the panel (also skills). */
  statTexts: Record<string, string>;
  calibration: CalibrationEntry[];
  skills: { statId: string; text: string }[];
  taskIds: string[];
  rejectedTasks: number;
  /** Lost-point questions no stat fits: no evidence, no task. */
  unmapped: string[];
  /** Stats with an exam_result of this exam (over all runs). */
  logged: string[];
  warnings: string[];
  /** The model's answer and its temp ids, to reproduce a run in tests. */
  raw: unknown;
  tempIds: Record<string, string>;
}

const SPEC: JsonSpec<ExamAnalysisRecord> = { version: 1, defaults: () => null as unknown as ExamAnalysisRecord, migrate: (d) => d };

export const analysisPath = (eventId: string) => `${ANALYSIS_FOLDER}/${eventId}.json`;

export async function readAnalysis(storage: StorageAdapter, eventId: string): Promise<ExamAnalysisRecord | null> {
  const path = analysisPath(eventId);
  return (await storage.exists(path)) ? readJson(storage, path, SPEC) : null;
}

type AnyEvent = LogEvent | DeviceLogEvent;

/** Stats that already have a result of this exam: from the log, and from the record (survives an event rename). */
export function loggedStats(events: readonly AnyEvent[], eventPath: string, record: Pick<ExamAnalysisRecord, "logged"> | null): Set<string> {
  const out = new Set(record?.logged ?? []);
  for (const e of events) if (e.ev === "exam_result" && e.event === eventPath) for (const id of Object.keys(e.stats ?? {})) out.add(id);
  return out;
}

/** Mastery on the exam day from what was logged before it, so a re-run sees the same numbers. */
export function masteryBeforeExam(events: readonly AnyEvent[], examDate: string, dayStart: string, seeds?: ReadonlyMap<string, Card>): (statId: string) => number | null {
  const at = studyDayStart(examDate, dayStart);
  const snap = replayLog(events.filter((e) => new Date(e.t).getTime() < at.getTime()), { seeds });
  return (id) => {
    const s = snap.states.get(id);
    return s ? masteryAt(s.card, at) : null;
  };
}

/**
 * When the evidence counts for FSRS: noon of the exam day, not the day the graded exam came back. Otherwise a review in
 * between would be replayed before the exam and the stat would look freshly tested weeks later. Never in the future.
 */
export function examResultTime(date: string, dayStart: string, now: string): string {
  const noon = new Date(studyDayStart(date, dayStart));
  noon.setHours(12, 0, 0, 0);
  const t = isoTimestamp(noon);
  return t < now ? t : now;
}

export function calibration(scores: Readonly<Record<string, number>>, before: (id: string) => number | null, text: (id: string) => string): CalibrationEntry[] {
  const out: CalibrationEntry[] = [];
  for (const [statId, score] of Object.entries(scores)) {
    const mastery = before(statId);
    if (mastery !== null && mastery >= CALIBRATION_MASTERY && rateExamScore(score) === 1) out.push({ statId, text: text(statId), mastery, score });
  }
  return out.sort((a, b) => b.mastery - b.score - (a.mastery - a.score));
}

const num = (n: number | null) => (n === null ? "?" : String(n));
const pct = (x: number) => `${Math.round(x * 100)} %`;

export function analysisMarkdown(r: ExamAnalysisRecord): string {
  const got = r.questions.reduce((a, q) => a + (q.got ?? 0), 0);
  const max = r.questions.reduce((a, q) => a + (q.max ?? 0), 0);
  const L = [ANALYSIS_HEADING, "", `${got} von ${max} Punkten · ${r.pages} Seite(n) · Lesbarkeit: ${r.legibility}. ${r.legibilityNote}`.trim(), "", "| Aufgabe | Punkte | Operator | Inhalt | Kommentar |", "|---|---|---|---|---|"];
  const cell = (s: string | null) => (s ?? "").replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");
  for (const q of r.questions) L.push(`| ${cell(q.label)} | ${num(q.got)}/${num(q.max)} | ${cell(q.operator)} | ${cell(q.summary)} | ${cell(q.comment)} |`);
  const weak = Object.entries(r.scores).filter(([, s]) => rateExamScore(s) === 1);
  if (weak.length) L.push("", "**Schwächen**", ...weak.map(([id, s]) => `- ${r.statTexts[id] ?? id} (${pct(s)})`));
  if (r.calibration.length) L.push("", "**Kalibrierung** (die App war zu sicher)", ...r.calibration.map((c) => `- ${c.text}: Stand ${pct(c.mastery)}, Klausur ${pct(c.score)}`));
  if (r.skills.length) L.push("", "**Skills**", ...r.skills.map((s) => `- ${s.text}`));
  if (r.taskIds.length) L.push("", `${r.taskIds.length} neue Aufgabe(n) aus verlorenen Punkten.`);
  for (const w of r.warnings) L.push("", `> ${w}`);
  return L.join("\n");
}

export interface ApplyDeps {
  storage: StorageAdapter;
  log: { append(e: LogEventInput): Promise<unknown> };
  bank: { load(subject: string): Promise<{ tasks: Task[] }>; upsert(subject: string, tasks: readonly Task[]): Promise<unknown> };
  /** Creates or reuses skill stats (main device, StatsPipeline.addSkills). */
  addSkills(items: readonly { subject: string; subjectName: string; text: string }[]): Promise<AtomicStat[]>;
  /** Writes the "## Analyse" section into the event note. */
  writeNote(eventId: string, section: string): Promise<void>;
  now(): string;
}

export interface ApplyInput {
  event: { id: string; path: string; date: string; subject: string; subjectName: string };
  run: ExamRun;
  pages: number;
  stats: readonly Pick<AtomicStat, "id" | "text">[];
  events: readonly AnyEvent[];
  dayStart: string;
  seeds?: ReadonlyMap<string, Card>;
  warnings?: readonly string[];
}

export async function applyExamAnalysis(d: ApplyDeps, input: ApplyInput): Promise<ExamAnalysisRecord> {
  const { event, run } = input;
  const res = run.value;
  const prior = await readAnalysis(d.storage, event.id);
  const examKey = prior?.examKey ?? event.id;
  const warnings = [...(input.warnings ?? []), ...run.warnings];
  const unreadable = res.legibility === "poor";
  if (unreadable && prior && prior.legibility !== "poor") {
    const kept = { ...prior, warnings: [...prior.warnings.filter((w) => w !== POOR_RERUN), POOR_RERUN] };
    await writeJson(d.storage, analysisPath(event.id), kept, SPEC);
    return kept;
  }
  if (unreadable) warnings.push(tr("The scan could not be read reliably, so no results or tasks were saved. Try sharper photos."));

  // Skills first: their temp ids are used by questions and tasks. The model words them differently each time, so only
  // the first run of an exam that found any creates them; later runs see them as listed stats.
  const ids = new Map(run.ids);
  const skills: ExamAnalysisRecord["skills"] = [...(prior?.skills ?? [])];
  const wanted = unreadable || skills.length ? [] : res.skills.filter((k) => k.text.trim() && k.questions.length);
  const made = wanted.length ? await d.addSkills(wanted.map((k) => ({ subject: event.subject, subjectName: event.subjectName, text: k.text.trim() }))) : [];
  wanted.forEach((k, i) => {
    ids.set(k.id, made[i].id);
    skills.push({ statId: made[i].id, text: made[i].text });
  });

  const questions = mapQuestions(res, ids);
  const scores = unreadable ? {} : statScores(questions);
  const texts = new Map(input.stats.map((s) => [s.id, s.text]));
  for (const s of skills) texts.set(s.statId, s.text);
  const statTexts: Record<string, string> = {};
  for (const id of new Set(questions.flatMap((q) => q.statIds))) statTexts[id] = texts.get(id) ?? id;

  // Tasks: same id per exam + question; tasks of an older run with no successor are disabled (files are never edited),
  // unless this run failed to make one for a question that still lost points. A question that returns is enabled again.
  const mapped = unreadable ? { tasks: [], rejected: [] } : mapExamTasks(res, questions, ids, { examId: examKey, created: d.now() });
  if (mapped.rejected.length) console.warn(`[studied-u] ${mapped.rejected.length} exam task(s) rejected`, mapped.rejected);
  await d.bank.upsert(event.subject, mapped.tasks);
  if (!unreadable) {
    const fresh = new Set(mapped.tasks.map((t) => t.id));
    const flagged = flaggedTasks(input.events);
    for (const id of fresh) if (flagged.get(id)?.note === REPLACED_NOTE) await d.log.append({ ev: "flag_task", task: id, cleared: true });
    const failed = new Set(mapped.rejected.map((r) => res.tasks[r.index].question).filter((label) => questions.some((q) => normLabel(q.label) === normLabel(label) && lostPoints(q))).map((label) => examTaskId(examKey, label)));
    // run.warnings = the tasks were held back (Gemini unreachable): says nothing about the old ones.
    if (!run.warnings.length)
      for (const t of (await d.bank.load(event.subject)).tasks)
        if (t.source === "exam" && t.origin?.examId === examKey && !fresh.has(t.id) && !failed.has(t.id) && !flagged.has(t.id)) await d.log.append({ ev: "flag_task", task: t.id, reason: "duplicate", note: REPLACED_NOTE });
  }

  // Evidence: each stat once per exam, the first result stands.
  const logged = loggedStats(input.events, event.path, prior);
  const newScores = Object.fromEntries(Object.entries(scores).filter(([id]) => !logged.has(id)));
  if (Object.keys(newScores).length) {
    await d.log.append({ ev: "exam_result", t: examResultTime(event.date, input.dayStart, d.now()), event: event.path, stats: newScores });
    for (const id of Object.keys(newScores)) logged.add(id);
  }

  const before = masteryBeforeExam(input.events, event.date, input.dayStart, input.seeds);
  if (!unreadable)
    await saveProfileExam(d.storage, event.subject, examKey, {
      date: event.date,
      questionTypes: res.questionTypes,
      operators: [...new Set(questions.flatMap((q) => (q.operator ? [q.operator] : [])))],
      points: questions.flatMap((q) => (q.max === null ? [] : [q.max])),
    });

  const record: ExamAnalysisRecord = {
    eventId: event.id,
    examKey,
    at: d.now(),
    pages: input.pages,
    provider: run.provider,
    costUsd: run.costUsd,
    legibility: res.legibility,
    legibilityNote: res.legibilityNote,
    questions,
    scores,
    statTexts,
    calibration: calibration(scores, before, (id) => texts.get(id) ?? id),
    skills,
    taskIds: mapped.tasks.map((t) => t.id),
    rejectedTasks: mapped.rejected.length,
    unmapped: questions.filter((q) => lostPoints(q) && !q.statIds.length).map((q) => q.label),
    logged: [...logged].sort(),
    warnings,
    raw: res,
    tempIds: Object.fromEntries(run.ids),
  };
  await writeJson(d.storage, analysisPath(event.id), record, SPEC);
  await d.writeNote(event.id, analysisMarkdown(record));
  return record;
}
