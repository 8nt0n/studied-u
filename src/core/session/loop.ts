// The Daily loop's inputs from the stored data (plan §6.1, §12 Phase 2): stats.json + replay snapshot + merged log +
// task bank → planDaily input for a study day. Pure; the Obsidian glue (src/obsidian/loop.ts) reads the files.

import { studyDayStart } from "../clock";
import type { ReplaySnapshot } from "../fsrs/model";
import type { DeviceLogEvent, LogEvent } from "../model/log";
import type { SharedSettings } from "../model/settings";
import type { AtomicStat } from "../model/stat";
import type { Task } from "../model/task";
import { topicId, type TopicAssignment } from "../stats/topics";
import { flaggedTasks, lastShown } from "../tasks/bank";
import { planDaily, planStats, recentDailySubjects, type DailyFocus, type DailyInput, type DailyPlan } from "./planner";

export interface LoopData {
  stats: readonly AtomicStat[];
  /** Replay of the merged log (with SR seeds). */
  snapshot: ReplaySnapshot;
  events: readonly (LogEvent | DeviceLogEvent)[];
  /** Merged task bank per subject id. */
  tasks: Readonly<Record<string, readonly Task[]>>;
  shared: SharedSettings;
  /** Effective AI topics (topics.json + overrides); stats without one use their note as the topic. */
  assignments?: Readonly<Record<string, TopicAssignment>>;
  subjects?: readonly { id: string; name: string }[];
  /** Focus of the last Wrap-Up that applies to a study day (core/reflection/journal.ts activeFocus). */
  focusFor?: (day: string) => DailyFocus | null;
}

/** "Fächer/…/🌀 Spiralmodell.md" → "Spiralmodell" (leading emoji/punctuation dropped). */
export function noteTitle(file: string): string {
  const base = file.split("/").pop()!.replace(/\.md$/i, "");
  return base.replace(/^[^\p{L}\p{N}]+/u, "").trim() || base;
}

/** Topic id of a stat for the timeline: its AI topic, else a topic named after its note (before grouping ran). */
export function statTopic(stat: Pick<AtomicStat, "id" | "file" | "subject" | "area">, assignments?: Readonly<Record<string, TopicAssignment>>): string {
  const t = assignments?.[stat.id];
  if (t) return topicId(t);
  return topicId({ subject: stat.subject ?? "", area: stat.area ?? null, path: [noteTitle(stat.file)] });
}

/** planDaily input for `day` (deterministic: R at the study day's start, seeded selection). */
export function dailyInput(day: string, d: LoopData, sessionId?: string): DailyInput {
  const at = studyDayStart(day, d.shared.dayStart);
  const byId = new Map(d.stats.map((s) => [s.id, s]));
  const topicOf = (id: string) => {
    const s = byId.get(id);
    return s ? statTopic(s, d.assignments) : null;
  };
  const input: DailyInput = {
    day,
    stats: planStats(d.stats, d.snapshot, { at, retention: d.shared.retention, topicOf }),
    tasks: d.tasks,
    settings: d.shared,
    recentSubjects: recentDailySubjects(d.events, day),
    lastShown: lastShown(d.events),
    flagged: flaggedTasks(d.events),
    at,
  };
  if (sessionId) input.sessionId = sessionId;
  if (d.subjects) input.subjects = d.subjects;
  const focus = d.focusFor?.(day);
  if (focus) input.focus = focus;
  return input;
}

/** Stats that are new or still weak on a study day: mastery below the first task level. */
export function weakStats(day: string, d: LoopData): Set<string> {
  return new Set(dailyInput(day, d).stats.filter((s) => s.mastery < d.shared.taskLevels.level1).map((s) => s.id));
}

export function planDay(day: string, d: LoopData, sessionId?: string): DailyPlan {
  return planDaily(dailyInput(day, d, sessionId));
}
