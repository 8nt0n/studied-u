// Joins the core runner state with the timeline drawing: rows (core timelineRows), the time labels and how far the
// green line has run inside the running row. Pure, unit-tested.
import type { RunnerState } from "../../core/session/runner";
import { timelineRows } from "../../core/session/results";
import type { TimelineSubjectVM } from "../vm/session";
import { subjectTimeLabel, topicTimeLabel } from "./format";

export interface LiveTimeline {
  subjects: TimelineSubjectVM[];
  subjectLabels: string[];
  topicLabels: string[][];
  /** 0..1: the running subject's share of its time used (how far the green line runs through its block). */
  activeProgress: number;
}

type RowState = "done" | "active" | "pending";

/**
 * Topics with the same name in one subject are one row (a Focus session lists every stat of a note as its own
 * topic, two notes can both have a "Laubblatt"): 22 rows of "Weimarer Republik" say nothing.
 */
function mergeSameNamedTopics<T extends { name: string; budgetSeconds: number; remainingSeconds: number; state: RowState }, S extends { topics: T[] }>(subject: S): S {
  const rows = new Map<string, T>();
  for (const topic of subject.topics) {
    const row = rows.get(topic.name);
    if (!row) {
      rows.set(topic.name, { ...topic });
      continue;
    }
    row.budgetSeconds += topic.budgetSeconds;
    row.remainingSeconds += topic.remainingSeconds;
    row.state = row.state === "active" || topic.state === "active" ? "active" : row.state === "done" && topic.state === "done" ? "done" : "pending";
  }
  return { ...subject, topics: [...rows.values()] };
}

/** Time used in ms by the items matching `pick`, the running one included (precise, unlike the rounded rows). */
function usedMs(state: RunnerState, pick: (i: number) => boolean): number {
  let ms = 0;
  state.plan.items.forEach((_, i) => {
    if (!pick(i)) return;
    ms += state.outcomes[i]?.ms ?? 0;
    if (i === state.cursor && state.timer) ms += state.timer.elapsedMs;
  });
  return ms;
}

export function sessionTimeline(state: RunnerState): LiveTimeline {
  const subjects = timelineRows(state).map(mergeSameNamedTopics);
  let activeProgress = 0;
  const item = state.cursor !== null ? state.plan.items[state.cursor] : undefined;
  const seg = item && state.plan.subjects?.find((s) => s.id === item.subject);
  if (item && seg) {
    // The running subject's share of its time: the green line runs through the subject's block by it (layout.ts).
    const budget = seg.budgetSeconds * 1000;
    const used = usedMs(state, (i) => state.plan.items[i]!.subject === seg.id);
    activeProgress = budget > 0 ? Math.min(1, used / budget) : 1;
  }
  return {
    subjects,
    subjectLabels: subjects.map((s) => subjectTimeLabel(s.state, s.budgetSeconds, s.remainingSeconds)),
    topicLabels: subjects.map((s) => s.topics.map((t) => topicTimeLabel(t.state, t.budgetSeconds, t.remainingSeconds))),
    activeProgress,
  };
}
