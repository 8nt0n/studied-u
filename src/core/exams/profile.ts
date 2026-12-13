// Teacher profile per subject (plan §7.3): <data>/profiles/<subject>.json. One entry per exam, so a re-run replaces
// its entry; the summary for prompts is computed from all entries.

import type { StorageAdapter } from "../storage/adapter";
import { readJson, writeJson, type JsonSpec } from "../storage/json";

export interface ProfileExam {
  date: string;
  questionTypes: string[];
  operators: string[];
  /** Max points per question. */
  points: number[];
}

export interface TeacherProfile {
  subject: string;
  exams: Record<string, ProfileExam>;
}

const SPEC: JsonSpec<TeacherProfile> = { version: 1, defaults: () => ({ subject: "", exams: {} }), migrate: (d) => d as TeacherProfile };

export const profilePath = (subject: string) => `profiles/${subject}.json`;

export async function readProfile(storage: StorageAdapter, subject: string): Promise<TeacherProfile | null> {
  const path = profilePath(subject);
  return (await storage.exists(path)) ? readJson(storage, path, SPEC) : null;
}

export async function saveProfileExam(storage: StorageAdapter, subject: string, examId: string, exam: ProfileExam): Promise<TeacherProfile> {
  const p = (await readProfile(storage, subject)) ?? { subject, exams: {} };
  const next = { ...p, exams: { ...p.exams, [examId]: exam } };
  await writeJson(storage, profilePath(subject), next, SPEC);
  return next;
}

function ranked(lists: readonly (readonly string[])[], max: number): string[] {
  const n = new Map<string, number>();
  for (const l of lists) for (const x of l) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, max).map(([x, c]) => (c > 1 ? `${x} (${c}×)` : x));
}

/** A few lines for the generate_tasks prompt; null without data. */
export function profileText(p: TeacherProfile | null): string | null {
  const exams = Object.values(p?.exams ?? {});
  if (!exams.length) return null;
  const points = exams.flatMap((e) => e.points);
  const L = [`Based on ${exams.length} graded exam(s).`];
  const types = ranked(exams.map((e) => e.questionTypes), 8);
  const ops = ranked(exams.map((e) => e.operators), 8);
  if (types.length) L.push(`Question types: ${types.join(", ")}.`);
  if (ops.length) L.push(`Operatoren: ${ops.join(", ")}.`);
  if (points.length) L.push(`Points per question: ${Math.min(...points)}–${Math.max(...points)}, mean ${Math.round((points.reduce((a, b) => a + b, 0) / points.length) * 10) / 10}.`);
  return L.join("\n");
}
