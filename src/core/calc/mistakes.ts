// Your typical mistakes (plan §15.6): when the first mistake of a calculation falls into the same category twice
// within 14 days in one subject, a skill stat for it is proposed in the Review inbox. Accepting goes through
// StatsPipeline.addSkills (anchored in Skills.md); from then on the grader and the generator get it as a known trap
// (TaskService knownTraps). "Not now" is stored in <data>/inbox/mistakes.json, and only mistakes after it count again.

import { sameSkill } from "../exams/skills";
import type { AnswerEvent, DeviceLogEvent, LogEvent } from "../model/log";
import { MISTAKE_CATEGORIES, type MistakeCategory } from "../prompts/grade-calc";
import type { StorageAdapter } from "../storage/adapter";
import { readJson, writeJson, type JsonSpec } from "../storage/json";

export const MISTAKE_WINDOW_DAYS = 14;
export const MISTAKE_REPEATS = 2;

/** The skill stat a repeated category becomes (a "Kann …" sentence, like the exam analysis writes). */
export const MISTAKE_SKILLS: Readonly<Record<MistakeCategory, string | null>> = {
  Vorzeichen: "Kann beim Umformen und beim Auflösen von Klammern die Vorzeichen sicher beachten",
  Abschreiben: "Kann Zahlen und Terme aus der Aufgabe und aus der Zeile davor fehlerfrei übernehmen",
  "Klammer/binomische Formel": "Kann Klammern richtig auflösen und die binomischen Formeln sicher anwenden",
  Rechenregel: "Kann die Rechenregeln für Potenzen, Brüche, Logarithmen und Ableitungen richtig anwenden",
  Ansatz: "Kann für eine Rechenaufgabe den passenden Lösungsansatz wählen",
  Einheit: "Kann Ergebnisse mit der richtigen Einheit angeben",
  unvollständig: "Kann Rechnungen vollständig zu Ende führen und alle Fälle berücksichtigen",
  Notation: "Kann Rechenwege in mathematisch korrekter Schreibweise aufschreiben",
  sonstiges: null,
};

export interface MistakeProposal {
  /** `<subject>|<category>`. */
  key: string;
  subject: string;
  category: MistakeCategory;
  /** The skill stat's text. */
  text: string;
  /** Mistakes of this category in the window. */
  count: number;
  /** ISO time of the newest one. */
  last: string;
}

export interface MistakeState {
  /** Proposal key → ISO time of "Not now". */
  declined: Record<string, string>;
}

export const MISTAKES_PATH = "inbox/mistakes.json";

export const MISTAKES_SPEC: JsonSpec<MistakeState> = {
  version: 1,
  defaults: () => ({ declined: {} }),
  normalize: (d) => {
    const x = d as Partial<MistakeState> | null;
    const declined: Record<string, string> = {};
    if (x?.declined && typeof x.declined === "object") for (const [k, v] of Object.entries(x.declined)) if (typeof v === "string") declined[k] = v;
    return { declined };
  },
};

export const mistakeKey = (subject: string, category: string): string => `${subject}|${category}`;

const isCategory = (c: unknown): c is MistakeCategory => typeof c === "string" && (MISTAKE_CATEGORIES as readonly string[]).includes(c);

/**
 * Proposals from the log: per subject and category, the mistakes of the last 14 days (after a "Not now" only the
 * newer ones); two or more make a proposal, unless the subject already has that skill.
 */
export function mistakeProposals(
  events: readonly (LogEvent | DeviceLogEvent)[],
  o: {
    now: Date;
    /** Subject of a task id (null when the task is unknown). */
    subjectOf: (taskId: string) => string | null;
    /** Existing skill stats (kind "skill"). */
    skills: readonly { subject?: string | undefined; text: string }[];
    declined?: Readonly<Record<string, string>>;
  },
): MistakeProposal[] {
  const since = new Date(o.now.getTime() - MISTAKE_WINDOW_DAYS * 86_400_000).toISOString();
  const now = o.now.toISOString();
  const groups = new Map<string, MistakeProposal>();
  for (const e of events) {
    if (e.ev !== "answer") continue;
    const a = e as AnswerEvent;
    if (!isCategory(a.mistake) || !MISTAKE_SKILLS[a.mistake] || a.t < since || a.t > now) continue;
    const subject = o.subjectOf(a.task);
    if (!subject) continue;
    const key = mistakeKey(subject, a.mistake);
    const declined = o.declined?.[key];
    if (declined && a.t <= declined) continue;
    const g = groups.get(key) ?? { key, subject, category: a.mistake, text: MISTAKE_SKILLS[a.mistake]!, count: 0, last: a.t };
    g.count++;
    if (a.t > g.last) g.last = a.t;
    groups.set(key, g);
  }
  return [...groups.values()]
    .filter((g) => g.count >= MISTAKE_REPEATS && !o.skills.some((s) => s.subject === g.subject && sameSkill(s.text, g.text)))
    .sort((a, b) => (a.last < b.last ? 1 : a.last > b.last ? -1 : a.key < b.key ? -1 : 1));
}

/** <data>/inbox/mistakes.json: the "Not now" times (main device only, like the rest of the inbox). */
export class MistakeStore {
  constructor(private readonly storage: StorageAdapter) {}

  async get(): Promise<MistakeState> {
    return readJson(this.storage, MISTAKES_PATH, MISTAKES_SPEC);
  }

  async decline(key: string, at: string): Promise<void> {
    const s = await this.get();
    s.declined[key] = at;
    await writeJson(this.storage, MISTAKES_PATH, s, MISTAKES_SPEC);
  }
}
