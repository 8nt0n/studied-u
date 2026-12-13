// Bundled by scripts/pack-context.mjs: what Claude needs before making a quiz pack (plan §15.7 step 2). For an exam
// (or a subject): its stats with mastery and the level the app picks for them now, computed like the plugin does
// (replay of the synced logs + SR seeds of the linked cards), the notes they come from and the tasks that already
// exist for them, so a pack fills the gaps instead of repeating. Read-only.

import "./node-window";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { Card as FsrsCard } from "ts-fsrs";
import { parseEventNote, type EventRecord } from "../src/core/events/notes";
import { profilePath } from "../src/core/exams/profile";
import { fsrsMastery, replayLog, statSeeds } from "../src/core/fsrs/model";
import { cardSeed, importCards } from "../src/core/import/cards";
import type { AtomicStat } from "../src/core/model/stat";
import { isLesson, type Task, type TaskLevel } from "../src/core/model/task";
import { STATS_PATH, STATS_SPEC } from "../src/core/stats/store";
import { decodeVersioned } from "../src/core/storage/json";
import { readMergedLog } from "../src/core/storage/log";
import { loadSharedSettings } from "../src/core/storage/settings-file";
import { TaskBank } from "../src/core/tasks/bank";
import { levelFor } from "../src/core/tasks/select";
import { FolderStorage } from "./lib/folder-storage";

export interface ContextInput {
  /** Vault root. */
  vault: string;
  /** Data folder inside the vault ("Studied.u"). */
  dataFolder: string;
  /** An event (file name without ".md", or "Events/<name>.md") or a subject id. */
  target: string;
  /** Only stats whose note path contains this (any case), or whose Lernbereich id is this. */
  filter?: string;
  /** Also list the existing tasks of these stats (type, level, source, prompt). */
  tasks?: boolean;
  json?: boolean;
}

export interface StatRow {
  id: string;
  tier: AtomicStat["tier"];
  kind: AtomicStat["kind"];
  text: string;
  file: string;
  /** Block id in the note: find the block with `^<anchor>`. */
  anchor: string;
  /** 0–1, null = never practised. */
  mastery: number | null;
  due: boolean;
  /** The level the Daily and Test-Prep pick for it now (settings › task levels). */
  level: TaskLevel;
  reviews: number;
  /** YYYY-MM-DD of the last review (logged or from the SR seed). */
  last: string | null;
  /** Usable tasks per level (no lessons, no retired tasks), and how many of them come from packs. */
  tasks: [number, number, number];
  packTasks: number;
}

interface ContextData {
  exam: { id: string; date: string; days: number; subject: string | null; body: string; scope: number; missing: string[] } | null;
  subject: string;
  profile: string | null;
  packs: { folder: string; tasks: number }[];
  rows: StatRow[];
  taskList: { statIds: string[]; type: string; level: number; source: string; prompt: string }[];
}

const DAY_MS = 86_400_000;
const pct = (m: number | null) => (m === null ? "  –" : `${Math.round(m * 100)}%`.padStart(4));
const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export async function run(input: ContextInput): Promise<{ ok: boolean; text: string }> {
  const root = path.join(input.vault, input.dataFolder);
  const storage = new FolderStorage(root);
  if (!(await storage.exists(STATS_PATH))) return { ok: false, text: `no ${STATS_PATH} in ${root}: wrong vault or data folder (--data)?` };
  const { stats, cardLinks } = decodeVersioned(await storage.readText(STATS_PATH), STATS_SPEC, STATS_PATH).data;
  const shared = await loadSharedSettings(storage);
  const now = new Date();

  // ---- what the pack is for
  const events: EventRecord[] = [];
  for (const f of (await storage.list("Events")).files.filter((f) => f.endsWith(".md"))) {
    const e = parseEventNote(f, await storage.readText(f));
    if (e) events.push(e);
  }
  const target = input.target.replace(/^Events\//, "").replace(/\.md$/i, "");
  const event = events.find((e) => e.id === target) ?? null;
  const subject = event?.subject ?? target;
  const byId = new Map(stats.map((s) => [s.id, s]));
  const active = (s: AtomicStat) => s.status === "active";
  let scope: AtomicStat[];
  const notes: string[] = [];
  if (event?.scope?.length) {
    scope = event.scope.map((id) => byId.get(id)).filter((s): s is AtomicStat => !!s && active(s));
  } else if (stats.some((s) => s.subject === subject)) {
    if (event) notes.push(`This event has no scope yet, so all ${subject} stats are listed. Set the scope in the app (exam page) to narrow it.`);
    scope = stats.filter((s) => s.subject === subject && active(s));
  } else {
    const subjects = [...new Set(stats.map((s) => s.subject).filter(Boolean))].sort();
    return {
      ok: false,
      text: [
        `"${input.target}" is neither an event in ${input.dataFolder}/Events nor a subject id.`,
        `events: ${events.map((e) => e.id).sort().join(" | ") || "(none)"}`,
        `subjects: ${subjects.join(", ")}`,
      ].join("\n"),
    };
  }
  if (input.filter) {
    const f = input.filter.toLowerCase();
    scope = scope.filter((s) => s.file.toLowerCase().includes(f) || s.area === input.filter);
  }

  // ---- mastery, the way the plugin computes it (StudyLoop.context)
  const cardSeeds = new Map<string, FsrsCard | null>();
  for (const file of new Set(Object.keys(cardLinks).map((k) => k.slice(0, k.lastIndexOf("#"))))) {
    const text = await fs.readFile(path.join(input.vault, ...file.split("/")), "utf8").catch(() => null);
    if (text === null) continue;
    for (const card of importCards(file, text)) cardSeeds.set(card.key, cardSeed(card, { dayStart: shared.dayStart }));
  }
  const snap = replayLog((await readMergedLog(storage)).events, { seeds: statSeeds(cardLinks, cardSeeds) });
  const tiers = new Map(stats.map((s) => [s.id, s.tier]));
  const mastery = fsrsMastery(snap, { now, tierOf: (id) => tiers.get(id), retention: shared.retention });

  // ---- tasks that exist already
  const ids = new Set(scope.map((s) => s.id));
  const bank = await new TaskBank(storage, "pack-context").loadAll();
  const tasks: Task[] = [...bank.values()].flatMap((b) => b.tasks).filter((t) => !isLesson(t.type) && t.statIds.some((id) => ids.has(id)));
  const packs = new Map<string, number>();
  for (const t of tasks) if (t.source === "pack" && t.origin?.file && (!event || t.origin.examId === event.id)) packs.set(t.origin.file, (packs.get(t.origin.file) ?? 0) + 1);

  const rows: StatRow[] = scope.map((s) => {
    const m = mastery.get(s.id);
    const mem = snap.states.get(s.id);
    const own = tasks.filter((t) => t.statIds.includes(s.id));
    const last = mem?.card.last_review ? localDay(new Date(mem.card.last_review)) : null;
    return {
      id: s.id,
      tier: s.tier,
      kind: s.kind,
      text: s.text,
      file: s.file,
      anchor: s.anchor,
      mastery: m ? m.mastery : null,
      due: m?.due ?? false,
      level: levelFor(m?.mastery ?? 0, shared.taskLevels),
      reviews: mem?.reviews ?? 0,
      last,
      tasks: [0, 1, 2].map((l) => own.filter((t) => t.level === l).length) as [number, number, number],
      packTasks: own.filter((t) => t.source === "pack").length,
    };
  });
  rows.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : (a.mastery ?? -1) - (b.mastery ?? -1) || (a.id < b.id ? -1 : 1)));

  const profile = (await storage.exists(profilePath(subject))) ? `${input.dataFolder}/${profilePath(subject)}` : null;
  const data: ContextData = {
    exam: event
      ? {
          id: event.id,
          date: event.date,
          days: Math.round((new Date(`${event.date}T00:00:00`).getTime() - new Date(`${localDay(now)}T00:00:00`).getTime()) / DAY_MS),
          subject: event.subject ?? null,
          body: event.body,
          scope: event.scope?.length ?? 0,
          missing: (event.scope ?? []).filter((id) => !byId.get(id) || !active(byId.get(id)!)),
        }
      : null,
    subject,
    profile,
    packs: [...packs].map(([folder, n]) => ({ folder, tasks: n })),
    rows,
    taskList: input.tasks
      ? tasks
          .map((t) => ({ statIds: t.statIds.filter((id) => ids.has(id)), type: t.type, level: t.level, source: t.source, prompt: promptOf(t) }))
          .sort((a, b) => (a.statIds[0]! < b.statIds[0]! ? -1 : a.statIds[0]! > b.statIds[0]! ? 1 : a.level - b.level))
      : [],
  };
  if (input.json) return { ok: true, text: JSON.stringify({ ...data, notes }, null, 2) };
  return { ok: true, text: [...notes, ...describe(data, input.dataFolder)].join("\n") };
}

/** The task's question in one line (for spotting repeats). */
function promptOf(t: Task): string {
  const p = t.payload as unknown as Record<string, unknown>;
  const raw = t.type === "flashcard" ? p.front : t.type === "cloze" ? p.text : t.type === "label" ? `labels on ${String(p.image)}` : t.type === "html" ? (p.file ?? "inline quiz") : t.type === "match" ? ((p.prompt as string) || (p.pairs as { left: string }[]).map((x) => x.left).join(" / ")) : (p.question ?? p.prompt);
  return String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, 110);
}

function describe(d: ContextData, dataFolder: string): string[] {
  const out: string[] = [];
  const rows = d.rows;
  if (d.exam) {
    const when = d.exam.days === 0 ? "today" : d.exam.days > 0 ? `in ${d.exam.days} days` : `${-d.exam.days} days ago`;
    out.push(`Exam "${d.exam.id}" · ${d.subject} · ${d.exam.date} (${when}) · ${rows.length} stats in scope`);
    if (d.exam.missing.length) out.push(`  scope ids that are gone or not active: ${d.exam.missing.join(", ")}`);
    if (d.exam.body) out.push(`  your description: ${d.exam.body.replace(/\s+/g, " ").slice(0, 400)}`);
  } else out.push(`Subject ${d.subject} · ${rows.length} active stats`);
  out.push(`  teacher profile: ${d.profile ?? "none yet"}`);
  out.push(`  packs already imported for this: ${d.packs.map((p) => `${p.folder} (${p.tasks})`).join(", ") || "none"}`);
  if (!rows.length) return out;

  const known = rows.filter((r) => r.mastery !== null);
  const mean = known.length ? known.reduce((a, r) => a + r.mastery!, 0) / rows.length : 0;
  const lv = [0, 1, 2].map((l) => rows.filter((r) => r.level === l).length);
  out.push(
    `  mastery: mean ${Math.round(mean * 100)}% (never practised counts 0) · never practised ${rows.length - known.length} · due ${rows.filter((r) => r.due).length} · core ${rows.filter((r) => r.tier === "core").length}`,
  );
  out.push(`  level now: L0 ${lv[0]} · L1 ${lv[1]} · L2 ${lv[2]} · stats without a task at their level: ${rows.filter((r) => !r.tasks[r.level]).length}`);
  const weak = rows
    .filter((r) => r.tier === "core")
    .sort((a, b) => (a.mastery ?? -1) - (b.mastery ?? -1))
    .slice(0, 10);
  if (weak.length) out.push(`  weakest core stats: ${weak.map((r) => `${r.id} ${pct(r.mastery).trim()}`).join(", ")}`);

  out.push("", `Notes (paths from the vault root; the stat's block ends with ^<anchor>):`);
  const files = new Map<string, StatRow[]>();
  for (const r of rows) files.set(r.file, [...(files.get(r.file) ?? []), r]);
  for (const [file, rs] of files) out.push(`  ${file}  (${rs.length} stat${rs.length === 1 ? "" : "s"})`);

  out.push("", "Stats (by note, weakest first):", "  id      tier   kind          mast lvl due  rev last        tasks L0/L1/L2 (pack)  text");
  let file = "";
  for (const r of rows) {
    if (r.file !== file) {
      file = r.file;
      out.push(`  -- ${file.split("/").slice(-2).join("/")}`);
    }
    out.push(
      `  ${r.id.padEnd(7)} ${r.tier.padEnd(6)} ${r.kind.padEnd(13)} ${pct(r.mastery)} L${r.level}  ${r.due ? "due" : "   "} ${String(r.reviews).padStart(3)} ${(r.last ?? "never").padEnd(10)}  ${`${r.tasks.join("/")}${r.packTasks ? ` (${r.packTasks})` : ""}`.padEnd(22)} ${r.text.slice(0, 90)}`,
    );
  }
  if (d.taskList.length) {
    out.push("", `Existing tasks for these stats (${d.taskList.length}):`);
    for (const t of d.taskList) out.push(`  ${t.statIds.join(",").padEnd(14)} ${t.type.padEnd(9)} L${t.level} ${t.source.padEnd(5)} ${t.prompt}`);
  }
  out.push("", `Read with: ${dataFolder}/stats.json for the full stat records; pack-check checks a pack against them.`);
  return out;
}
