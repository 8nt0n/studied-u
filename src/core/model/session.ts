/** Sessions (plan §6). */

export type SessionKind = "daily" | "testprep" | "repeatly" | "focus" | "wrapup";

import type { TaskLevel, TaskType } from "./task";

/** One planned step of a session. */
export interface SessionPlanItem {
  task: string;
  statIds: string[];
  /** Segment id (PlanSubject.id): a subject id, or FOCUS_SEGMENT for the Wrap-Up focus. */
  subject?: string;
  /** Topic id (core/stats/topics.ts) the item is listed under in the timeline. */
  topic?: string;
  estSeconds: number;
  /** Task type and level, so the runner can rate the answer (fsrs/rating.ts). */
  type?: TaskType;
  level?: TaskLevel;
}

/** A timeline row of the plan: a subject (or the focus) with a fixed time budget, and its topics. */
export interface PlanSubject {
  id: string;
  name: string;
  /** Fixed time for this subject, including room for one +30 s. */
  budgetSeconds: number;
  /** The Wrap-Up focus segment. */
  focus?: boolean;
  topics: { id: string; name: string; budgetSeconds: number }[];
}

/** The full plan, written into the `session_start` log event. */
export interface SessionPlan {
  kind: SessionKind;
  /** Study day (YYYY-MM-DD, see core/clock.ts). */
  day: string;
  items: SessionPlanItem[];
  /** Planned length in minutes. */
  minutes: number;
  /** Exam event (note path) for a Test-Prep. */
  event?: string;
  /** Session id the plan was made for (also on session_start). */
  id?: string;
  /** Timeline rows in session order; items are grouped by them in the same order. */
  subjects?: PlanSubject[];
  /** Daily only: due core stats left out of the plan (the Settings backlog trend reads it from the log). */
  backlog?: number;
}

/** sessions/<id>.json: Repeatlys and Focus sessions you created (Dailys and Test-Preps are planned on the fly). */
export interface Session {
  id: string;
  kind: SessionKind;
  title?: string;
  /** ISO time. */
  created: string;
  /** Study day it is scheduled for (YYYY-MM-DD); absent = "now / whenever". */
  scheduledFor?: string;
  /** Focus: repeat on N consecutive days. */
  repeatDays?: number;
  /** Stats the session is about (Focus: strictly these; Repeatly: the skipped ones). */
  statIds: string[];
  /** Pre-planned items (Repeatly: explain → easier tasks → the skipped task again). */
  items?: SessionPlanItem[];
  /** Session this one was created from (Repeatly). */
  fromSession?: string;
  /** Focus: practise only this quiz pack's tasks ("packs/<folder>", plan §15.4). */
  pack?: string;
}
