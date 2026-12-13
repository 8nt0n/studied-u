/** Log events (plan §5.1): one JSON object per line in log/<device>/<YYYY-MM>.jsonl, append-only. */

import type { SessionPlan } from "./session";

/** FSRS rating: 1 again · 2 hard · 3 good · 4 easy. */
export type Rating = 1 | 2 | 3 | 4;

interface EventBase {
  /** ISO time in UTC, e.g. "2026-10-25T16:02:11Z". */
  t: string;
  /** Schema version of the line; missing = 1. */
  v?: number;
}

export interface AnswerEvent extends EventBase {
  ev: "answer";
  session: string;
  task: string;
  ratings: Record<string, Rating>;
  /** 0–1. */
  score: number;
  ms: number;
  extended: boolean;
  /** calc: category of the first mistake (plan §15.6), for the repeated-mistake proposals (core/calc/mistakes.ts). */
  mistake?: string;
}

export interface SessionStartEvent extends EventBase {
  ev: "session_start";
  session: string;
  plan: SessionPlan;
}

export interface SessionEndEvent extends EventBase {
  ev: "session_end";
  session: string;
  /** false = aborted. */
  completed: boolean;
  ms: number;
}

export interface SkipEvent extends EventBase {
  ev: "skip";
  session: string;
  task: string;
  statIds: string[];
  ms: number;
}

export interface TimeoutEvent extends EventBase {
  ev: "timeout";
  session: string;
  task: string;
  /** Stats of the task: each gets Again in the replay (no answer event is written for a timeout). */
  statIds?: string[];
  ms: number;
}

export interface ExtendEvent extends EventBase {
  ev: "extend";
  session: string;
  task: string;
  seconds: number;
}

export interface FlagTaskEvent extends EventBase {
  ev: "flag_task";
  task: string;
  reason?: "wrong" | "unclear" | "duplicate" | "too_easy" | "too_hard" | "other";
  note?: string;
  /** Takes the flag back (an exam question that returned on a re-run). */
  cleared?: boolean;
  /**
   * Set when the flag button closed the running task of this session (runner flag()); resumeSession rebuilds that
   * item from it. A flag on a task that was already answered has none.
   */
  session?: string;
  /** Time spent on the task before it was flagged (with `session`). */
  ms?: number;
}

/** A started Test-Prep had nothing to offer that day: Fully Prepared doesn't wait for it. */
export interface PrepEmptyEvent extends EventBase {
  ev: "prep_empty";
  /** The day's Test-Prep id, testprep-<day>-<slug>. */
  session: string;
}

export interface TopicOverrideEvent extends EventBase {
  ev: "topic_override";
  stat: string;
  /** Topic id from topics.json; null = back to the AI grouping. */
  topic: string | null;
}

export interface ExamResultEvent extends EventBase {
  ev: "exam_result";
  /** Event note path (Events/<date> <title>.md). */
  event: string;
  /** Notenpunkte 0–15. */
  grade?: number;
  /** Per-stat result from the exam analysis (§7.3), 0–1. */
  stats?: Record<string, number>;
}

export type AiProvider = "deepseek" | "gemini";
export type AiFallbackReason = "filter" | "refusal" | "invalid_json" | "timeout" | "http_error" | "trigger_word";

export interface AiFallbackEvent extends EventBase {
  ev: "ai_fallback";
  job: string;
  from: AiProvider;
  to: AiProvider;
  reason: AiFallbackReason;
  subject?: string;
  /** Why, in the provider's words (short); only for diagnosis. */
  detail?: string;
}

export interface AiUsageEvent extends EventBase {
  ev: "ai_usage";
  job: string;
  provider: AiProvider;
  model: string;
  inTokens: number;
  outTokens: number;
  /** Cache-hit input tokens, if the provider reports them. */
  cachedTokens?: number;
  /** Estimated cost in USD at the time of the call. */
  costUsd?: number;
}

export type LogEvent =
  | AnswerEvent
  | SessionStartEvent
  | SessionEndEvent
  | SkipEvent
  | TimeoutEvent
  | ExtendEvent
  | FlagTaskEvent
  | PrepEmptyEvent
  | TopicOverrideEvent
  | ExamResultEvent
  | AiFallbackEvent
  | AiUsageEvent;

export type LogEventType = LogEvent["ev"];

export const LOG_EVENT_TYPES: readonly LogEventType[] = [
  "answer",
  "session_start",
  "session_end",
  "skip",
  "timeout",
  "extend",
  "flag_task",
  "prep_empty",
  "topic_override",
  "exam_result",
  "ai_fallback",
  "ai_usage",
];

/** A log event without its time (the writer stamps `t`). */
export type LogEventInput = LogEvent extends infer E ? (E extends LogEvent ? Omit<E, "t" | "v"> & { t?: string } : never) : never;

/** An event as returned by the merged reader: plus the device that wrote it. */
export type DeviceLogEvent = LogEvent & { device: string };
