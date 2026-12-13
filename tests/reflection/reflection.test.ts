import { describe, expect, it } from "vitest";
import { fillPinkNoise, fillWhiteNoise, loopableNoise } from "../../src/core/audio/noise";
import type { ScopeNode } from "../../src/core/events";
import { barHeights, buildLibrary, nextTrack, resolveChoice } from "../../src/core/music/library";
import { activeFocus, buildFocusPrompt, hasJournalText, journalPath, parseJournal, runWrapupFocus, serializeJournal, setJournalFocus, statChanges, weekActivity, weekRange, type JournalEntry, type WeekSummary } from "../../src/core/reflection";
import { DEFAULT_QUOTES, loadQuotes, parseQuotes, quoteOfDay } from "../../src/core/quotes";
import type { LogEvent } from "../../src/core/model/log";
import type { SessionPlan } from "../../src/core/model/session";
import type { AtomicStat } from "../../src/core/model/stat";
import { backlogAdvice, backlogHistory } from "../../src/core/session/backlog";
import { todoList, dayRecords } from "../../src/core/session/calendar";
import { planDaily } from "../../src/core/session/planner";
import { MemoryStorage } from "../../src/core/storage/memory";
import { earnedTrophies, lockedRules, mergeTrophies, parseTrophies, syncTrophies, trophyIcon, TROPHY_RULES, type TrophyFacts } from "../../src/core/trophies";
import { bankFor, settings, stat } from "../session/helpers";

const t = (day: string, h = 12) => `${day}T${String(h).padStart(2, "0")}:00:00.000Z`;

function daily(day: string, opts: { score?: number; n?: number; completed?: boolean } = {}): LogEvent[] {
  const session = `daily-${day}`;
  const n = opts.n ?? 2;
  const plan: SessionPlan = { kind: "daily", day, id: session, minutes: 15, items: Array.from({ length: n }, (_, i) => ({ task: `t${i}`, statIds: [`s${i}`], estSeconds: 30, type: "flashcard" as const })) };
  const out: LogEvent[] = [{ ev: "session_start", t: t(day), session, plan }];
  for (let i = 0; i < n; i++) out.push({ ev: "answer", t: t(day, 13), session, task: `t${i}`, ratings: {}, score: opts.score ?? 1, ms: 30_000, extended: false });
  out.push({ ev: "session_end", t: t(day, 14), session, completed: opts.completed ?? true, ms: 60_000 });
  return out;
}

function run(kind: SessionPlan["kind"], id: string, day: string, completed = true): LogEvent[] {
  return [
    { ev: "session_start", t: t(day), session: id, plan: { kind, day, id, minutes: 5, items: [] } },
    { ev: "session_end", t: t(day), session: id, completed, ms: 0 },
  ];
}

const facts = (events: LogEvent[], extra: Partial<TrophyFacts> = {}): TrophyFacts => ({ today: "2026-12-31", dayStart: "04:00", events, exams: [], subjects: [], ...extra });

const days = (from: number, n: number) => Array.from({ length: n }, (_, i) => `2026-10-${String(from + i).padStart(2, "0")}`);

describe("week", () => {
  it("covers the 7 study days up to the Wrap-Up day", () => {
    expect(weekRange("2026-10-31")).toEqual({ from: "2026-10-25", to: "2026-10-31" });
  });

  it("sums time, tasks, accuracy and leaves lessons out of the accuracy", () => {
    const events: LogEvent[] = [
      ...daily("2026-10-24"), // before the week
      ...daily("2026-10-26", { score: 1 }),
      ...daily("2026-10-27", { score: 0.2 }),
      { ev: "session_start", t: t("2026-10-28"), session: "r", plan: { kind: "repeatly", day: "2026-10-28", minutes: 2, items: [{ task: "x", statIds: [], estSeconds: 30, type: "explain" }, { task: "y", statIds: [], estSeconds: 30 }] } },
      { ev: "answer", t: t("2026-10-28"), session: "r", task: "x", ratings: {}, score: 1, ms: 1000, extended: false },
      { ev: "skip", t: t("2026-10-28"), session: "r", task: "y", statIds: [], ms: 500 },
    ];
    expect(weekActivity(events, "2026-10-25", "2026-10-31")).toEqual({ ms: 121_500, tasks: 6, attempted: 5, correct: 2, accuracy: 0.4 });
  });

  it("ranks gains and losses, ignores tiny changes and archived stats", () => {
    const s = (id: string, status: AtomicStat["status"] = "active") => ({ id, text: id, status }) as AtomicStat;
    const before: Record<string, number> = { a: 0.2, b: 0.5, c: 0.5, d: 0.8, e: 0.5 };
    const after: Record<string, number> = { a: 0.6, b: 0.6, c: 0.505, d: 0.4, e: 0.9 };
    const r = statChanges([s("a"), s("b"), s("c"), s("d"), s("e", "archived")], (id) => before[id]!, (id) => after[id]!);
    expect(r.gains.map((c) => c.id)).toEqual(["a", "b"]);
    expect(r.losses.map((c) => c.id)).toEqual(["d"]);
  });
});

const week: WeekSummary = { from: "2026-10-25", to: "2026-10-31", ms: 4_320_000, tasks: 64, attempted: 60, correct: 45, accuracy: 0.75, dailysDone: 6, streak: 6, bestStreak: 11, gains: [{ id: "a", text: "Spiralmodell", before: 0.2, after: 0.6 }], losses: [] };
const entry = (o: Partial<JournalEntry> = {}): JournalEntry => ({ week: "2026-W44", date: "2026-10-31", howWas: "Gut: \"viel\" geschafft\nzweite Zeile", weakSpots: "Integrale", focusText: "mehr Mathe: Ableitungen", mood: 4, sleep: null, stress: 2, focusLabel: "", focusStats: [], focusPending: true, ...o });

describe("journal", () => {
  it("names the note after the ISO week", () => {
    expect(journalPath("2026-10-31")).toBe("Journal/2026-W44.md");
    expect(journalPath("2027-01-02")).toBe("Journal/2026-W53.md");
  });

  it("round-trips the answers through a readable note", () => {
    const text = serializeJournal(entry({ focusStats: ["s-1", "s-2"], focusLabel: "Mathe: Ableitungen", focusPending: false }), week);
    expect(text).toContain("## How did the week go?");
    expect(text).toContain("- Time: 1 h 12 min");
    expect(text).toContain("Spiralmodell (20 % → 60 %)");
    expect(parseJournal(text)).toMatchObject({ date: "2026-10-31", howWas: 'Gut: "viel" geschafft\nzweite Zeile', mood: 4, sleep: null, stress: 2, focusStats: ["s-1", "s-2"], focusLabel: "Mathe: Ableitungen", focusPending: false });
  });

  it("empty answers come back empty, not as the dash", () => {
    expect(parseJournal(serializeJournal(entry({ howWas: "  " }), week))!.howWas).toBe("");
  });

  it("setJournalFocus changes only the focus keys", () => {
    const text = `${serializeJournal(entry({ focusStats: ["old"] }), week).replace("mood: 4", "mood: 4\nmine: yes")}Hand edit\n`;
    const next = setJournalFocus(text, { focusLabel: "Ableitungen", focusStats: ["a", "b"], focusPending: false });
    const parsed = parseJournal(next)!;
    expect(parsed).toMatchObject({ focusStats: ["a", "b"], focusLabel: "Ableitungen", focusPending: false, mood: 4 });
    expect(next).toContain("mine: yes");
    expect(next).toContain("Hand edit");
    expect(next).not.toContain("old");
  });

  it("the focus runs from the day after the Wrap-Up up to the next Wrap-Up day", () => {
    const list = [entry({ focusStats: ["a"], focusLabel: "A" }), entry({ date: "2026-10-24", week: "2026-W43", focusStats: ["old"], focusLabel: "Old" })];
    expect(activeFocus(list, "2026-10-31")?.label).toBe("Old");
    expect(activeFocus(list, "2026-11-01")).toEqual({ label: "A", statIds: ["a"] });
    expect(activeFocus(list, "2026-11-07")?.label).toBe("A");
    expect(activeFocus(list, "2026-11-08")).toBeNull();
    expect(activeFocus([entry()], "2026-11-01")).toBeNull();
  });

  it("the planner gives the focus its 25 % segment", () => {
    const stats = [stat("a1", "mathe", 0.5), stat("b1", "bio", 0.5), stat("c1", "mathe", 0.5)];
    const focus = activeFocus([entry({ focusStats: ["a1"], focusLabel: "Ableitungen" })], "2026-11-01");
    const { plan } = planDaily({ day: "2026-11-01", stats, tasks: bankFor(stats), settings, focus });
    expect(plan.subjects?.[0]).toMatchObject({ id: "focus", name: "Ableitungen", focus: true });
  });
});

describe("focus job", () => {
  const tree: ScopeNode[] = [{ id: "m", label: "Mathe", mastery: 0, statIds: ["x", "y"], children: [{ id: "x", label: "Ableitung", mastery: 0, statIds: ["x"], statId: "x", children: [] }, { id: "y", label: "Integral", mastery: 0, statIds: ["y"], statId: "y", children: [] }] }];

  const journal = { howWas: "viel Stress", weakSpots: "Ableitungen", focusText: "  mehr Integrale ", mood: 2, sleep: null, stress: 4 };

  it("sends every journal field and the tree", () => {
    const { prompt, ids } = buildFocusPrompt(journal, tree);
    for (const part of ["viel Stress", "Ableitungen", "mehr Integrale", "Mood: 2 of 5", "Stress: 4 of 5", "- s2: Integral"]) expect(prompt).toContain(part);
    expect(prompt).not.toContain("Sleep");
    expect(ids.get("s2")).toBe("y");
  });

  it("works from any written answer", () => {
    expect(hasJournalText({ howWas: "", weakSpots: "Ableitungen", focusText: "" })).toBe(true);
    expect(hasJournalText({ howWas: " ", weakSpots: "", focusText: "" })).toBe(false);
  });

  it("maps temp ids, drops unknown ones and keeps the model's order", async () => {
    const router = { generateJSON: async () => ({ ok: true, value: { statIds: ["s2", "s9", "s1", "s2"], label: "Analysis" } }) } as never;
    expect(await runWrapupFocus(router, { journal, tree })).toMatchObject({ statIds: ["y", "x"], label: "Analysis" });
  });
});

describe("trophies", () => {
  const names = (f: TrophyFacts) => earnedTrophies(f).map((x) => x.Name);

  it("uses the keys of the spec and picks the day it was reached", () => {
    const e = earnedTrophies(facts(days(1, 8).flatMap((d) => daily(d))));
    expect(e.find((x) => x.Name === "First Daily")).toEqual({ Name: "First Daily", Date: "2026-10-01", Description: "Finished your first Daily." });
    expect(e.find((x) => x.Name === "Week Streak")?.Date).toBe("2026-10-07");
    expect(e.some((x) => x.Name === "Month Streak")).toBe(false);
  });

  it("an aborted Daily counts for nothing, a gap breaks the streak", () => {
    expect(names(facts(daily("2026-10-01", { completed: false })))).not.toContain("First Daily");
    expect(names(facts([...days(1, 6), ...days(8, 6)].flatMap((d) => daily(d))))).not.toContain("Week Streak");
  });

  it("grades, from the event notes", () => {
    const exams = [{ id: "e1", title: "Bio", date: "2026-10-02", grade: 12 }, { id: "e2", title: "Mathe", date: "2026-10-09", grade: 13 }, { id: "e3", title: "Open", date: "2026-10-10", grade: null }];
    const e = earnedTrophies(facts([], { exams }));
    expect(e.find((x) => x.Name === "Top Grade")).toMatchObject({ Date: "2026-10-09", Description: "13 points in Mathe." });
    expect(e.some((x) => x.Name === "Perfect Exam")).toBe(false);
  });

  it("Fully Prepared needs a finished run on every day up to the exam", () => {
    const exam = { id: "2026-10-10 Mathe", title: "Mathe", date: "2026-10-10", grade: null };
    const id = (d: string) => `testprep-${d}-2026-10-10-mathe`;
    const full = ["2026-10-08", "2026-10-09"].flatMap((d) => run("testprep", id(d), d));
    expect(earnedTrophies(facts(full, { exams: [exam] })).find((x) => x.Name === "Fully Prepared")?.Date).toBe("2026-10-09");
    expect(names(facts(run("testprep", id("2026-10-08"), "2026-10-08"), { exams: [exam] }))).not.toContain("Fully Prepared");
    const aborted = [...run("testprep", id("2026-10-08"), "2026-10-08"), ...run("testprep", id("2026-10-09"), "2026-10-09", false)];
    expect(names(facts(aborted, { exams: [exam] }))).not.toContain("Fully Prepared");
  });

  it("subject core: 80 % with enough stats, one trophy per subject", () => {
    const subjects = [{ name: "Mathe", coreMastery: 0.81, coreCount: 5, lastDay: "2026-10-05" }, { name: "Bio", coreMastery: 0.9, coreCount: 2, lastDay: "2026-10-05" }, { name: "Deutsch", coreMastery: 0.7, coreCount: 9, lastDay: null }];
    const e = earnedTrophies(facts([], { subjects }));
    expect(e.map((x) => [x.Name, x.Date])).toEqual([["Core Master: Mathe", "2026-10-05"]]);
    expect(lockedRules(e).some((r) => r.name === "Core Master")).toBe(false);
    expect(trophyIcon("Core Master: Mathe")).toBe("brain_3d.png");
  });

  it("the smaller rules", () => {
    const flawless = daily("2026-10-01", { n: 5, score: 1 });
    expect(names(facts(flawless))).toContain("Flawless Daily");
    expect(names(facts(daily("2026-10-01", { n: 5, score: 0 })))).not.toContain("Flawless Daily");
    expect(names(facts([...daily("2026-10-01"), ...run("focus", "f", "2026-10-01")]))).toContain("Extra Mile");
    expect(names(facts([...daily("2026-10-01"), ...run("wrapup", "wrapup-2026-10-01", "2026-10-01")]))).not.toContain("Extra Mile");
    expect(names(facts([...daily("2026-10-01"), ...daily("2026-10-05")]))).toContain("Comeback");
    expect(names(facts([...daily("2026-10-01"), ...daily("2026-10-03")]))).not.toContain("Comeback");
    expect(names(facts(run("wrapup", "w", "2026-10-03")))).toContain("Reflective");
  });

  it("merging is idempotent, keeps own entries and the earlier date", () => {
    const own = { Name: "Rocket", Date: "2026-01-01", Description: "mine" };
    const a = mergeTrophies([own], [{ Name: "First Daily", Date: "2026-10-05", Description: "x" }]);
    expect(a.added.map((x) => x.Name)).toEqual(["First Daily"]);
    expect(a.list.map((x) => x.Name)).toEqual(["Rocket", "First Daily"]);
    expect(mergeTrophies(a.list, [{ Name: "First Daily", Date: "2026-10-05", Description: "x" }]).changed).toBe(false);
    expect(mergeTrophies(a.list, [{ Name: "First Daily", Date: "2026-10-04", Description: "x" }]).list[1]!.Date).toBe("2026-10-04");
  });

  it("two devices with the same log write the same file, the second writes nothing", async () => {
    const f = facts(days(1, 2).flatMap((d) => daily(d)));
    const a = new MemoryStorage();
    await syncTrophies(a, f);
    const text = await a.readText("trophies.json");
    expect(Object.keys(JSON.parse(text)[0])).toEqual(["Name", "Date", "Description"]);
    const r = await syncTrophies(a, f);
    expect(r.added).toEqual([]);
    expect(await a.readText("trophies.json")).toBe(text);
    const b = new MemoryStorage();
    await syncTrophies(b, f);
    expect(await b.readText("trophies.json")).toBe(text);
  });

  it("a broken file reads as empty, the rules rebuild it", () => {
    expect(parseTrophies("{oops")).toEqual([]);
    expect(parseTrophies('[{"Name":"A","Date":"2026-01-01"},3]')).toEqual([{ Name: "A", Date: "2026-01-01", Description: "" }]);
  });

  it("icons exist for every rule, unknown names map to an emoji file", () => {
    for (const r of TROPHY_RULES) expect(r.icon).toMatch(/_3d(_default)?\.png$/);
    expect(trophyIcon("Rocket Launch")).toBe("rocket_launch_3d.png");
  });
});

describe("Wrap-Up in the calendar", () => {
  it("a finished Wrap-Up ticks the TO-DO but is no extra session", () => {
    const events = [...daily("2026-10-31"), ...run("wrapup", "wrapup-2026-10-31", "2026-10-31")];
    const todo = todoList({ today: "2026-10-31", events, settings: { dailyMinutes: 15, wrapUpWeekday: 6 } });
    expect(todo[0]!.items.find((i) => i.kind === "wrapup")?.done).toBe(true);
    expect(dayRecords(events).get("2026-10-31")?.level).toBe(3);
  });
});

describe("quotes", () => {
  it("creates the default file on first use, and leaves an edited one alone", async () => {
    const s = new MemoryStorage();
    expect(await loadQuotes(s)).toEqual(DEFAULT_QUOTES);
    expect(JSON.parse(await s.readText("quotes.json"))).toEqual(DEFAULT_QUOTES);
    await s.writeText("quotes.json", '{"home":[{"text":"Mine","author":"Me"}],"daily":[]}');
    const q = await loadQuotes(s);
    expect(q.home).toEqual([{ text: "Mine", author: "Me" }]);
    expect(q.daily).toEqual(DEFAULT_QUOTES.daily);
  });

  it("is tolerant", () => {
    expect(parseQuotes("nope")).toEqual(DEFAULT_QUOTES);
    expect(parseQuotes('{"home":["Just text"]}').home).toEqual([{ text: "Just text", author: "" }]);
  });

  it("stays the same all day and walks through the list", () => {
    const list = DEFAULT_QUOTES.home;
    expect(quoteOfDay(list, "2026-10-31")).toEqual(quoteOfDay(list, "2026-10-31"));
    const seen = new Set(Array.from({ length: list.length }, (_, i) => quoteOfDay(list, `2026-${i < 30 ? "11" : "12"}-${String((i % 30) + 1).padStart(2, "0")}`).text));
    expect(seen.size).toBe(list.length);
  });
});

describe("music library", () => {
  const lib = buildLibrary(new Map([["lofi", ["S/music/lofi/B.mp3", "S/music/lofi/B.jpg", "S/music/lofi/A.mp3", "S/music/lofi/notes.txt"]], ["empty", []], ["rain-sounds", ["S/music/rain-sounds/Rain.ogg"]]]));

  it("pairs covers, drops empty types, always ends with the noises", () => {
    expect(lib.map((c) => c.label)).toEqual(["Lofi", "Rain sounds", "Noise"]);
    expect(lib[0]!.tracks).toEqual([
      { title: "A", category: "lofi", coverPath: null, generated: false },
      { title: "B", category: "lofi", coverPath: "S/music/lofi/B.jpg", generated: false },
    ]);
    expect(buildLibrary(new Map()).map((c) => c.id)).toEqual(["noise"]);
  });

  it("loops within a type", () => {
    expect(nextTrack(lib, { title: "A", category: "lofi" })?.title).toBe("B");
    expect(nextTrack(lib, { title: "B", category: "lofi" })?.title).toBe("A");
    expect(nextTrack(lib, { title: "Rain", category: "rain-sounds" })?.title).toBe("Rain");
    expect(nextTrack(lib, { title: "X", category: "gone" })).toBeNull();
  });

  it("falls back to brown noise when the remembered track is gone", () => {
    expect(resolveChoice(lib, { title: "B", category: "lofi" }).coverPath).toBe("S/music/lofi/B.jpg");
    expect(resolveChoice(lib, { title: "Old", category: "lofi" }).title).toBe("Brown Noise");
    expect(resolveChoice(lib, null).generated).toBe(true);
  });

  it("maps analyser bins to bars inside the range", () => {
    const h = barHeights(new Uint8Array(128).fill(255), 35, 2, 14);
    expect(h).toHaveLength(35);
    expect(Math.max(...h)).toBe(14);
    expect(Math.max(...barHeights(new Uint8Array(128), 35, 2, 14))).toBe(2);
  });
});

describe("noise", () => {
  it("white and pink stay in range", () => {
    for (const fill of [fillWhiteNoise, fillPinkNoise]) {
      const out = fill(new Float32Array(48000));
      expect(Math.max(...out.map(Math.abs))).toBeLessThanOrEqual(1);
      expect(Math.max(...out.map(Math.abs))).toBeGreaterThan(0.05);
    }
  });

  it("the loop point of brown noise has no jump", () => {
    const out = loopableNoise("brown", 48000, 4000);
    expect(Math.abs(out[out.length - 1]! - out[0]!)).toBeLessThan(0.04); // one sample step at most
  });
});

describe("backlog", () => {
  const events = (values: number[]): LogEvent[] =>
    values.map((backlog, i) => {
      const day = `2026-10-${String(10 + i).padStart(2, "0")}`;
      return { ev: "session_start", t: t(day), session: `daily-${day}`, plan: { kind: "daily", day, items: [], minutes: 15, backlog } };
    });

  it("reads the trend from the log, one point per day", () => {
    const e = [...events([3, 5]), { ...events([9])[0]!, session: "daily-2026-10-10-2" } as LogEvent];
    expect(backlogHistory(e)).toEqual([{ day: "2026-10-10", backlog: 9 }, { day: "2026-10-11", backlog: 5 }]);
  });

  it("suggests a longer Daily only while it keeps growing", () => {
    const today = (backlog: number) => ({ day: "2026-10-20", backlog });
    expect(backlogAdvice(today(30), backlogHistory(events([4, 10, 20])), 15)).toEqual({ count: 30, growing: true, suggestedMinutes: 20 });
    expect(backlogAdvice(today(90), backlogHistory(events([10, 20])), 15).suggestedMinutes).toBe(30);
    expect(backlogAdvice(today(15), backlogHistory(events([10, 20])), 15)).toEqual({ count: 15, growing: false, suggestedMinutes: null });
    expect(backlogAdvice(today(5), [], 15).growing).toBe(false);
  });
});
