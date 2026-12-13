// Regression tests of the Phase 6 review (docs/phase6.md).
import { afterEach, describe, expect, it, vi } from "vitest";
import { addDays, isoWeek } from "../../src/core/clock";
import { audioFileOf, buildLibrary } from "../../src/core/music/library";
import type { LogEvent } from "../../src/core/model/log";
import { activeFocus, answersHash, applyFocusResult, jobFocusOnResave, journalPath, parseJournal, recentJournalFiles, serializeJournal, setJournalFocus, weekSummary, type JournalEntry, type WeekSummary } from "../../src/core/reflection";
import { replayLog } from "../../src/core/fsrs/model";
import { todoList } from "../../src/core/session/calendar";
import { earnedTrophies, emptyPrepSessions, MAX_TOASTS, toastsFor, type TrophyRecord } from "../../src/core/trophies";
import { MusicEngine, type MusicHost } from "../../src/ui/music/engine";
import type { MusicTrackVM } from "../../src/ui/vm/common";

const WEEK: WeekSummary = { from: "2026-10-25", to: "2026-10-31", ms: 3_600_000, tasks: 10, attempted: 10, correct: 7, accuracy: 0.7, dailysDone: 5, streak: 3, bestStreak: 9, gains: [], losses: [] };
const entry = (o: Partial<JournalEntry> = {}): JournalEntry => ({ week: "2026-W44", date: "2026-10-31", howWas: "ok", weakSpots: "", focusText: "Grenzwerte", mood: 4, sleep: null, stress: null, focusLabel: "", focusStats: [], focusPending: true, ...o });

describe("journal", () => {
  it("New Year: the ISO week of the note", () => {
    expect(journalPath("2027-01-02")).toBe("Journal/2026-W53.md");
    expect(journalPath("2027-01-04")).toBe("Journal/2027-W01.md");
    expect(isoWeek("2025-12-29")).toBe("2026-W01");
    expect(isoWeek("2026-12-31")).toBe("2026-W53");
  });

  it("the focus reaches over New Year, from the next day to the next Wrap-Up day", () => {
    const e = entry({ date: "2026-12-26", focusStats: ["a"] });
    expect(activeFocus([e], "2026-12-26")).toBeNull();
    expect(activeFocus([e], "2026-12-27")).not.toBeNull();
    expect(activeFocus([e], "2027-01-02")).not.toBeNull();
    expect(activeFocus([e], "2027-01-03")).toBeNull();
  });

  it("saving again keeps what the user added to the note", () => {
    const first = serializeJournal(entry(), WEEK);
    const edited = first.replace("---\n# Wrap-Up", "---\n# Wrap-Up").replace("focus_label:", "ort: Bibliothek\nfocus_label:").replace("## How did", "- Time felt longer\n\n## How did").replace("# Wrap-Up 2026-W44\n", "# Wrap-Up 2026-W44\n\nSchwere Woche.\n") + "\n## Notizen\nNicht vergessen: Bio.\n";
    const again = serializeJournal(entry({ howWas: "besser" }), { ...WEEK, tasks: 12 }, edited);
    expect(again).toContain("ort: Bibliothek");
    expect(again).toContain("- Time felt longer");
    expect(again).toContain("Schwere Woche.");
    expect(again).toContain("## Notizen\nNicht vergessen: Bio.");
    expect(again).toContain("- Tasks: 12");
    expect(again).not.toContain("- Tasks: 10");
    expect(parseJournal(again)!.howWas).toBe("besser");
    expect(serializeJournal(entry(), WEEK, serializeJournal(entry(), WEEK))).toBe(first);
  });

  it("only week notes count as recent", () => {
    expect(recentJournalFiles(["Journal/2026-W43.md", "Journal/2026-W44.md", "Journal/Vorlage.md", "Journal/Zettel.md"], 1)).toEqual(["Journal/2026-W44.md"]);
  });

  const resolved = entry({ focusPending: false, focusStats: ["a", "b"], focusLabel: "Grenzwerte", focusHash: answersHash(entry()) });

  it("re-save with changed answers drops the job's stats and asks again", () => {
    const f = jobFocusOnResave(resolved, { howWas: "ok", weakSpots: "", focusText: "Integrale", focusStatIds: ["a", "b"] });
    expect(f).toMatchObject({ focusStats: [], focusPending: true, focusLabel: "" });
  });

  it("re-save with the same answers keeps them; hand-picked ones are left alone", () => {
    expect(jobFocusOnResave(resolved, { howWas: "ok", weakSpots: " ", focusText: "Grenzwerte", focusStatIds: ["b", "a"] })).toMatchObject({ focusStats: ["a", "b"], focusPending: false, focusHash: resolved.focusHash });
    expect(jobFocusOnResave(resolved, { howWas: "ok", weakSpots: "", focusText: "Integrale", focusStatIds: ["a"] })).toBeNull();
    expect(jobFocusOnResave({ ...resolved, focusHash: undefined } as never, { howWas: "x", weakSpots: "", focusText: "", focusStatIds: ["a", "b"] })).toBeNull();
  });

  it("the hash survives the note", () => {
    const text = setJournalFocus(serializeJournal(entry(), WEEK), { focusLabel: "L", focusStats: ["a"], focusPending: false, focusHash: "abc" });
    expect(parseJournal(text)!.focusHash).toBe("abc");
    expect(parseJournal(setJournalFocus(text, { focusLabel: "", focusStats: [], focusPending: true }))!.focusHash).toBeUndefined();
  });

  it("a job result for answers that changed meanwhile is dropped", () => {
    const note = serializeJournal(entry(), WEEK);
    const read = answersHash(entry());
    const r = { label: "L", statIds: ["a"] };
    expect(parseJournal(applyFocusResult(note, read, r)!)).toMatchObject({ focusStats: ["a"], focusPending: false, focusHash: read });
    expect(applyFocusResult(serializeJournal(entry({ focusText: "Neu" }), WEEK), read, r)).toBeNull();
    expect(applyFocusResult(serializeJournal(entry({ focusStats: ["h"], focusPending: false }), WEEK), read, r)).toBeNull();
  });

  it("a Wrap-Up opened days later shows its own week, not today's mastery", () => {
    const answer = (t: string): LogEvent => ({ ev: "answer", t, session: "s", task: "x", ratings: { a: 3 }, score: 1, ms: 1, extended: false });
    const events = [answer("2026-10-20T12:00:00.000Z"), answer("2026-10-29T12:00:00.000Z"), answer("2026-11-03T12:00:00.000Z")];
    const input = { day: "2026-10-31", events, stats: [{ id: "a", text: "A", tier: "core", status: "active" }] as never, shared: { dayStart: "04:00", retention: { core: 0.9, detail: 0.8 } }, seeds: new Map() };
    const onDay = weekSummary({ ...input, now: new Date("2026-10-31T20:00:00.000Z"), events: events.slice(0, 2), snapshot: replayLog(events.slice(0, 2)) });
    const later = weekSummary({ ...input, now: new Date("2026-11-04T20:00:00.000Z"), snapshot: replayLog(events) });
    expect(later.gains[0]!.after).toBeLessThan(onDay.gains[0]!.after + 0.01);
    expect(later.gains[0]!.after).toBeGreaterThan(onDay.gains[0]!.after - 0.05);
  });
});

describe("missed Wrap-Up in the TO-DO", () => {
  const settings = { dailyMinutes: 15, wrapUpWeekday: 6 };
  const answer: LogEvent[] = [
    { ev: "session_start", t: "2026-10-30T12:00:00.000Z", session: "daily-2026-10-30", plan: { kind: "daily", day: "2026-10-30", id: "daily-2026-10-30", minutes: 15, items: [{ task: "t", statIds: ["s"], estSeconds: 30, type: "flashcard" }] } },
    { ev: "session_end", t: "2026-10-30T13:00:00.000Z", session: "daily-2026-10-30", completed: true, ms: 1 },
  ];
  const wrap = (today: string, events: LogEvent[]) => todoList({ today, events, settings })[0]!.items.filter((i) => i.kind === "wrapup");

  it("stays on the list until the next Wrap-Up day, opens that day's week", () => {
    expect(wrap("2026-11-03", answer)).toMatchObject([{ day: "2026-10-31", done: false, sessionId: "wrapup-2026-10-31" }]);
    expect(wrap("2026-11-06", answer)).toHaveLength(1);
    expect(wrap("2026-11-07", answer)).toMatchObject([{ day: "2026-11-07" }]);
  });

  it("not after a done one, not after a week without anything", () => {
    const done: LogEvent[] = [{ ev: "session_start", t: "2026-11-01T12:00:00.000Z", session: "wrapup-2026-10-31", plan: { kind: "wrapup", day: "2026-10-31", id: "wrapup-2026-10-31", minutes: 5, items: [] } }, { ev: "session_end", t: "2026-11-01T12:00:00.000Z", session: "wrapup-2026-10-31", completed: true, ms: 0 }];
    expect(wrap("2026-11-03", [...answer, ...done])).toHaveLength(0);
    expect(wrap("2026-11-03", [])).toHaveLength(0);
  });
});

describe("Fully Prepared and empty days", () => {
  const exam = { id: "2026-10-10 Mathe", title: "Mathe", date: "2026-10-10", grade: null };
  const id = (d: string) => `testprep-${d}-2026-10-10-mathe`;
  const done = (d: string): LogEvent[] => [
    { ev: "session_start", t: `${d}T12:00:00.000Z`, session: id(d), plan: { kind: "testprep", day: d, id: id(d), minutes: 5, items: [] } },
    { ev: "session_end", t: `${d}T12:00:00.000Z`, session: id(d), completed: true, ms: 0 },
  ];
  const earned = (events: LogEvent[]) => earnedTrophies({ today: "2026-12-31", dayStart: "04:00", events, exams: [exam], subjects: [] }).some((t) => t.Name === "Fully Prepared");
  const empty = (d: string): LogEvent => ({ ev: "prep_empty", t: `${d}T12:00:00.000Z`, session: id(d) });

  it("a day the planner left empty doesn't block it, a skipped day does", () => {
    const log = [...done("2026-10-07"), ...done("2026-10-09")];
    expect(earned(log)).toBe(false);
    expect(earned([...log, empty("2026-10-08")])).toBe(true);
  });

  it("notes an empty day only for a started exam, once", () => {
    const events = done("2026-10-07");
    const plans = (d: string, n: number) => [{ sessionId: id(d), plan: { kind: "testprep", day: d, items: Array(n).fill({}), minutes: 5 } as never }];
    expect(emptyPrepSessions(plans("2026-10-08", 0), events, "2026-10-08")).toEqual([id("2026-10-08")]);
    expect(emptyPrepSessions([{ sessionId: id("2026-10-08"), plan: null }], events, "2026-10-08")).toEqual([id("2026-10-08")]);
    expect(emptyPrepSessions(plans("2026-10-08", 2), events, "2026-10-08")).toEqual([]);
    expect(emptyPrepSessions(plans("2026-10-08", 0), [...events, empty("2026-10-08")], "2026-10-08")).toEqual([]);
    expect(emptyPrepSessions(plans("2026-10-08", 0), [], "2026-10-08")).toEqual([]);
  });
});

describe("trophy toasts", () => {
  it("a device that was away shows only the newest few", () => {
    const list: TrophyRecord[] = Array.from({ length: 8 }, (_, i) => ({ Name: `T${i}`, Date: addDays("2026-10-01", i), Description: "" }));
    expect(toastsFor(list, new Set(["T7"])).map((t) => t.Name)).toEqual(["T4", "T5", "T6"]);
    expect(toastsFor(list, new Set(list.map((t) => t.Name)))).toEqual([]);
    expect(MAX_TOASTS).toBe(3);
  });
});

describe("music engine", () => {
  const contexts: FakeContext[] = [];
  class FakeNode {
    connect(n: unknown) {
      return n;
    }
    disconnect() {}
  }
  class FakeContext {
    state = "running";
    closed = 0;
    sampleRate = 8000;
    currentTime = 0;
    destination = {};
    constructor() {
      contexts.push(this);
    }
    createAnalyser() {
      return Object.assign(new FakeNode(), { fftSize: 0, smoothingTimeConstant: 0, frequencyBinCount: 4, getByteFrequencyData() {} });
    }
    createGain() {
      return Object.assign(new FakeNode(), { gain: { value: 0, setTargetAtTime() {} } });
    }
    createMediaElementSource() {
      return new FakeNode();
    }
    addEventListener() {}
    resume() {
      return Promise.resolve();
    }
    close() {
      this.closed++;
      return Promise.resolve();
    }
  }
  class FakeAudio {
    src = "";
    currentTime = 0;
    plays: string[] = [];
    handlers = new Map<string, () => void>();
    addEventListener(k: string, f: () => void) {
      this.handlers.set(k, f);
    }
    pause() {}
    play() {
      this.currentTime = 1;
      this.plays.push(this.src);
      return Promise.resolve();
    }
  }
  const audios: FakeAudio[] = [];
  const track = (title: string): MusicTrackVM => ({ title, category: "lofi", coverPath: null, generated: false });
  const flush = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };

  function engine(over: Partial<MusicHost> = {}) {
    contexts.length = 0;
    audios.length = 0;
    vi.stubGlobal("AudioContext", FakeContext);
    vi.stubGlobal("Audio", class extends FakeAudio {
      constructor() {
        super();
        audios.push(this);
      }
    });
    vi.stubGlobal("URL", Object.assign(URL, { revokeObjectURL() {} }));
    const host: MusicHost = { library: async () => [{ id: "lofi", label: "Lofi", tracks: [track("A"), track("B")] }], fileUrl: async (t) => `blob:${t.title}`, loadPrefs: () => null, savePrefs() {}, ...over };
    return new MusicEngine(host);
  }

  afterEach(() => vi.unstubAllGlobals());

  it("a track ending during unload starts nothing afterwards", async () => {
    let finish: (v: never) => void = () => {};
    const e = engine();
    e.pick(track("A"));
    await flush();
    (e as unknown as { host: MusicHost }).host.library = () => new Promise((r) => (finish = r as never));
    audios[0]!.handlers.get("ended")!();
    e.dispose();
    finish([{ id: "lofi", label: "Lofi", tracks: [track("A"), track("B")] }] as never);
    await flush();
    expect(contexts).toHaveLength(1);
    expect(contexts[0]!.closed).toBe(1);
    expect(audios[0]!.plays).toEqual(["blob:A"]);
    expect(e.levels()).toBeNull();
  });

  it("after a failed pick the play button doesn't resume the old file under the new name", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const e = engine({ fileUrl: async (t) => (t.title === "B" ? Promise.reject(new Error("gone")) : `blob:${t.title}`) });
    e.pick(track("A"));
    await flush();
    e.pick(track("B"));
    await flush();
    expect(e.state.error).toContain("B");
    e.toggle();
    await flush();
    expect(audios[0]!.plays).toEqual(["blob:A"]);
    expect(e.state.playing).toBe(false);
  });

  it("the library failing at the end of a track is no unhandled rejection", async () => {
    const e = engine();
    e.pick(track("A"));
    await flush();
    (e as unknown as { host: MusicHost }).host.library = () => Promise.reject(new Error("no vault"));
    audios[0]!.handlers.get("ended")!();
    await flush();
    expect(e.state.track.title).toBe("A");
  });

  it("the file of a title is its audio file, not a sidecar", () => {
    expect(audioFileOf(["music/lofi/Song.jpg", "music/lofi/Song.lrc", "music/lofi/Song.mp3"], "Song")).toBe("music/lofi/Song.mp3");
    expect(audioFileOf(["music/lofi/Other.mp3"], "Song")).toBeUndefined();
    expect(buildLibrary(new Map()).map((c) => c.id)).toEqual(["noise"]);
  });
});
