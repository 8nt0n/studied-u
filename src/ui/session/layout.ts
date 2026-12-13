// Vertical layout of the session timeline (left half of TODO.png), in canvas px.
// Measured from the mockup: subject dots at y 201.5 / 502.5 / 802.5 (a block of ~300 px per subject),
// the first topic 68 px under its subject, topics 79.5 px apart, 74 px from the last topic to the next dot.
// Subjects with many topics get a taller block; if everything together runs past the bottom, all distances
// shrink by the same factor. Pure functions, unit-tested.
import type { ProgressState } from "../vm/session";

export const TIMELINE = {
  /** Center of the first subject dot. */
  top: 201.5,
  /** Lowest allowed row center (the mockup's last row sits at 941). */
  maxRowY: 1000,
  subjectPitch: 300,
  firstTopicOffset: 68,
  topicPitch: 79.5,
  gapAfterLastTopic: 74,
  /** The dotted track runs this far past the last row (mockup: 941 -> 987). */
  trackTail: 46,
  /** Dot radius: the green line stops at the edge of the next dot. */
  dotRadius: 10.5,
} as const;

export interface LayoutInput {
  state: ProgressState;
  topics: { state: ProgressState }[];
}

export interface TimelineRow {
  kind: "subject" | "topic";
  subject: number;
  /** Index of the topic inside its subject (-1 for the subject header). */
  topic: number;
  /** Vertical center of the row (dot center / middle of the text's cap height). */
  y: number;
  state: ProgressState;
}

export interface TimelineLayout {
  rows: TimelineRow[];
  /** Dotted grey track from the first dot down to here. */
  trackTop: number;
  trackBottom: number;
}

export function layoutTimeline(subjects: LayoutInput[]): TimelineLayout {
  const t = TIMELINE;
  const rows: TimelineRow[] = [];
  let y = 0; // offsets from t.top, scaled below if they don't fit
  subjects.forEach((subject, s) => {
    rows.push({ kind: "subject", subject: s, topic: -1, y, state: subject.state });
    subject.topics.forEach((topic, i) => {
      rows.push({ kind: "topic", subject: s, topic: i, y: y + t.firstTopicOffset + i * t.topicPitch, state: topic.state });
    });
    const n = subject.topics.length;
    const natural = n === 0 ? 0 : t.firstTopicOffset + (n - 1) * t.topicPitch + t.gapAfterLastTopic;
    y += Math.max(t.subjectPitch, natural);
  });
  const last = rows.length ? rows[rows.length - 1].y : 0;
  const room = t.maxRowY - t.top;
  const factor = last > room ? room / last : 1;
  for (const row of rows) row.y = t.top + row.y * factor;
  const lastY = rows.length ? rows[rows.length - 1].y : t.top;
  return { rows, trackTop: t.top, trackBottom: lastY + t.trackTail };
}

/**
 * Where the green progress line ends. Finished subjects are passed completely; inside the running subject the line
 * runs from its dot down to the edge of the next subject's dot by the share of the subject's time used
 * (`activeProgress`, 0..1), so it only ever moves down. Topics don't move it: a session switches back and forth
 * between a subject's topics (Focus, Test-Prep, spaced repeats), and a line that followed the running topic jumped
 * up and down. The running topic is highlighted instead (Timeline.svelte).
 * Returns null when nothing has started (no green line at all).
 */
export function progressEnd(layout: TimelineLayout, activeProgress: number): number | null {
  const subjects = layout.rows.filter((row) => row.kind === "subject");
  const index = subjects.findIndex((row) => row.state === "active");
  if (index === -1) {
    const allDone = subjects.length > 0 && subjects.every((row) => row.state === "done");
    return allDone ? layout.trackBottom : null;
  }
  const start = subjects[index]!.y;
  const next = subjects[index + 1];
  const end = next ? next.y - TIMELINE.dotRadius : layout.trackBottom;
  const p = Math.min(1, Math.max(0, activeProgress));
  return start + (end - start) * p;
}
