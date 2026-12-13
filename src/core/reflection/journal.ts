// Wrap-Up journal notes (plan §6.5): <data>/Journal/<YYYY>-W<ww>.md, frontmatter + a body that reads well in Obsidian.
// The note is the truth: the answers are read back from it, so hand edits count, and the Daily's focus comes from
// `focus_stats` in the frontmatter (written by hand-picking or by the wrapup_focus job).

import { addDays, isoWeek } from "../clock";
import { parseFrontmatterYaml, splitFrontmatter, yamlString } from "../events/notes";
import { hashText } from "../scan/hash";
import type { DailyFocus } from "../session/planner";
import type { WeekSummary } from "./week";

export const JOURNAL_FOLDER = "Journal";
export const WRAP_UP_ID_PREFIX = "wrapup-";

/** The emoji scale, 1 = worst. */
export const MOOD_ICONS = ["crying_face_3d.png", "disappointed_face_3d.png", "neutral_face_3d.png", "slightly_smiling_face_3d.png", "beaming_face_with_smiling_eyes_3d.png"] as const;

export interface JournalAnswers {
  howWas: string;
  weakSpots: string;
  focusText: string;
  /** 1–5. */
  mood: number | null;
  /** Optional, 1 (bad) – 5 (good). */
  sleep: number | null;
  /** Optional, 1 (calm) – 5 (high). */
  stress: number | null;
}

export interface JournalEntry extends JournalAnswers {
  week: string;
  /** Study day of the Wrap-Up. */
  date: string;
  focusLabel: string;
  focusStats: string[];
  /** The entry waits for the wrapup_focus job. */
  focusPending: boolean;
  /** Set when the job chose the stats: hash of the answers it read. Hand-picked stats have none. */
  focusHash?: string;
}

type FocusFields = Pick<JournalEntry, "focusLabel" | "focusStats" | "focusPending" | "focusHash">;
type Written = Pick<JournalAnswers, "howWas" | "weakSpots" | "focusText">;

export function answersHash(a: Written): string {
  return hashText([a.howWas, a.weakSpots, a.focusText].map((t) => t.trim()).join("\n\u0001"));
}

/**
 * Saving again over stats the job chose: same answers keep them; changed answers drop them and ask the job again, unless
 * the user changed the ticks himself. null = the user's own choice, nothing to carry over.
 */
export function jobFocusOnResave(saved: JournalEntry | null, input: Written & { focusStatIds: readonly string[] }): FocusFields | null {
  if (!saved?.focusHash) return null;
  const same = saved.focusStats.length === input.focusStatIds.length && saved.focusStats.every((id) => input.focusStatIds.includes(id));
  if (!same) return null;
  if (saved.focusHash === answersHash(input)) return { focusLabel: saved.focusLabel, focusStats: saved.focusStats, focusPending: false, focusHash: saved.focusHash };
  return { focusLabel: "", focusStats: [], focusPending: [input.howWas, input.weakSpots, input.focusText].some((t) => t.trim()) };
}

/** The job's result on the note as it is now; null = the note moved on while the job ran (it runs again for new answers). */
export function applyFocusResult(text: string, read: string, r: { label: string; statIds: readonly string[] }): string | null {
  const now = parseJournal(text);
  if (!now?.focusPending || now.focusStats.length || answersHash(now) !== read) return null;
  return setJournalFocus(text, { focusLabel: r.statIds.length ? r.label : "", focusStats: [...r.statIds], focusPending: false, focusHash: read });
}

export function journalPath(day: string): string {
  return `${JOURNAL_FOLDER}/${isoWeek(day)}.md`;
}

function duration(ms: number): string {
  const min = Math.round(ms / 60_000);
  return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`;
}

const pct = (v: number) => `${Math.round(v * 100)} %`;

/** Lines of "The week", also shown nowhere else: numbers for reading, the frontmatter has them for queries. */
function weekLines(w: WeekSummary): string[] {
  const change = (c: WeekSummary["gains"][number]) => `  - ${c.text.replace(/\s+/g, " ").trim()} (${pct(c.before)} → ${pct(c.after)})`;
  return [
    `- Time: ${duration(w.ms)}`,
    `- Tasks: ${w.tasks}`,
    `- Accuracy: ${w.accuracy === null ? "–" : pct(w.accuracy)}`,
    `- Dailys done: ${w.dailysDone} of 7`,
    `- Streak: ${w.streak} (best ${w.bestStreak})`,
    ...(w.gains.length ? ["- Biggest gains:", ...w.gains.map(change)] : []),
    ...(w.losses.length ? ["- Biggest losses:", ...w.losses.map(change)] : []),
  ];
}

const HEADINGS = { howWas: "How did the week go?", weakSpots: "Weak spots", focusText: "Focus for the Dailys" } as const;

const OWN_KEYS = /^(date|week|mood|sleep|stress|time_min|tasks|accuracy|streak|focus_\w+)\s*:/;
const GENERATED_WEEK_LINE = /^(- (Time|Tasks|Accuracy|Dailys done|Streak|Biggest gains|Biggest losses):|\s+- )/;

/** What the user added to an existing note: other frontmatter keys, text outside the generated parts, own sections. */
function handAdded(previous: string): { yaml: string[]; top: string[]; week: string[]; tail: string[] } {
  const { yaml, body } = splitFrontmatter(previous);
  const keep: string[] = [];
  let mine = false;
  for (const line of (yaml ?? "").split(/\r?\n/)) {
    if (/^[^\s-]/.test(line)) mine = !OWN_KEYS.test(line);
    if (mine && line.trim()) keep.push(line);
  }
  const known = new Set<string>(Object.values(HEADINGS));
  const tail: string[] = [];
  let week: string[] = [];
  for (const { title, text } of sectionList(body)) {
    if (title === "The week") week = text.split("\n").filter((l) => l.trim() && !GENERATED_WEEK_LINE.test(l));
    else if (!known.has(title)) tail.push(`## ${title}`, text, "");
  }
  const first = body.search(/^##\s/m);
  const top = (first < 0 ? body : body.slice(0, first)).split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("# Wrap-Up"));
  return { yaml: keep, top, week, tail };
}

/** The whole note. `previous` = the note it replaces: what the user added there stays. */
export function serializeJournal(entry: JournalEntry, week: WeekSummary, previous?: string): string {
  const own = previous ? handAdded(previous) : { yaml: [], top: [], week: [], tail: [] };
  const fm = ["---", `date: ${entry.date}`, `week: ${entry.week}`];
  const num = (k: string, v: number | null) => fm.push(`${k}:${v === null ? "" : ` ${v}`}`);
  num("mood", entry.mood);
  num("sleep", entry.sleep);
  num("stress", entry.stress);
  fm.push(`time_min: ${Math.round(week.ms / 60_000)}`, `tasks: ${week.tasks}`);
  num("accuracy", week.accuracy === null ? null : Math.round(week.accuracy * 100) / 100);
  fm.push(`streak: ${week.streak}`, ...own.yaml, ...focusLines(entry), "---");
  const section = (title: string, text: string) => [`## ${title}`, text.trim() || "–", ""];
  const body = [`# Wrap-Up ${entry.week}`, "", ...(own.top.length ? [...own.top, ""] : []), "## The week", ...weekLines(week), ...own.week, "", ...section(HEADINGS.howWas, entry.howWas), ...section(HEADINGS.weakSpots, entry.weakSpots), ...section(HEADINGS.focusText, entry.focusText), ...own.tail];
  return `${fm.join("\n")}\n${body.join("\n").trimEnd()}\n`;
}

function focusLines(f: FocusFields): string[] {
  const lines = [`focus_label:${f.focusLabel ? ` ${yamlString(f.focusLabel)}` : ""}`];
  if (f.focusStats.length) lines.push("focus_stats:", ...f.focusStats.map((id) => `  - ${yamlString(id)}`));
  else lines.push("focus_stats: []");
  lines.push(`focus_pending: ${f.focusPending}`);
  if (f.focusHash) lines.push(`focus_hash: ${yamlString(f.focusHash)}`);
  return lines;
}

function sectionList(body: string): { title: string; text: string }[] {
  const out: { title: string; text: string }[] = [];
  let title: string | null = null;
  let lines: string[] = [];
  const flush = () => {
    if (title !== null) out.push({ title, text: lines.join("\n").trim() });
  };
  for (const line of body.split(/\r?\n/)) {
    const m = /^##\s+(.+?)\s*$/.exec(line);
    if (m) {
      flush();
      title = m[1]!;
      lines = [];
    } else lines.push(line);
  }
  flush();
  return out;
}

const scale = (v: unknown): number | null => (typeof v === "number" && v >= 1 && v <= 5 ? Math.round(v) : null);

/** Journal note → entry; null when it has no frontmatter date. */
export function parseJournal(text: string): JournalEntry | null {
  const { yaml, body } = splitFrontmatter(text);
  if (yaml === null) return null;
  const fm = parseFrontmatterYaml(yaml);
  const date = String(fm.date ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parts = new Map(sectionList(body).map((s) => [s.title, s.text]));
  const answer = (k: keyof typeof HEADINGS) => {
    const t = parts.get(HEADINGS[k]) ?? "";
    return t === "–" ? "" : t;
  };
  return {
    week: isoWeek(date),
    date,
    howWas: answer("howWas"),
    weakSpots: answer("weakSpots"),
    focusText: answer("focusText"),
    mood: scale(fm.mood),
    sleep: scale(fm.sleep),
    stress: scale(fm.stress),
    focusLabel: typeof fm.focus_label === "string" ? fm.focus_label : "",
    focusStats: Array.isArray(fm.focus_stats) ? fm.focus_stats.map(String) : [],
    focusPending: fm.focus_pending === true,
    ...(typeof fm.focus_hash === "string" && fm.focus_hash ? { focusHash: fm.focus_hash } : {}),
  };
}

/** Writes the job's result into the note's frontmatter; everything else stays as it is (hand edits included). */
export function setJournalFocus(text: string, focus: FocusFields): string {
  const { yaml, body } = splitFrontmatter(text);
  if (yaml === null) return text;
  const kept: string[] = [];
  let dropping = false;
  for (const line of yaml.split(/\r?\n/)) {
    if (/^focus_(label|stats|pending|hash)\s*:/.test(line)) dropping = true;
    else if (!(dropping && /^\s+-\s/.test(line))) {
      dropping = false;
      kept.push(line);
    }
  }
  return `---\n${[...kept, ...focusLines(focus)].join("\n")}\n---\n${body}`;
}

/** The newest Wrap-Up notes among a folder's files; other notes in the folder don't count. */
export function recentJournalFiles(files: readonly string[], n: number): string[] {
  return files.filter((f) => /(^|\/)\d{4}-W\d{2}\.md$/.test(f)).sort().slice(-n);
}

/**
 * The focus for a study day: the newest Wrap-Up in the 7 days before it with stats (it applies from the day after the
 * Wrap-Up until the day of the next one).
 */
export function activeFocus(entries: readonly JournalEntry[], day: string): DailyFocus | null {
  let best: JournalEntry | null = null;
  for (const e of entries) {
    if (!e.focusStats.length || e.date >= day || addDays(e.date, 7) < day) continue;
    if (!best || e.date > best.date) best = e;
  }
  return best ? { label: best.focusLabel || "Focus", statIds: [...best.focusStats] } : null;
}
