import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative } from "node:path";
import { State } from "ts-fsrs";
import { describe, expect, it } from "vitest";
import { studyDayStart } from "../../src/core/clock";
import {
  cardKey,
  cardSeed,
  cardToTasks,
  countCards,
  easeToDifficulty,
  type ImportedCard,
  importCards,
  srToFsrs,
} from "../../src/core/import/cards";
import { defaultSharedSettings } from "../../src/core/model/settings";
import { extractBlocks } from "../../src/core/scan/blocks";
import { approximateSections } from "../../src/core/scan/markdown";
import { reconcile } from "../../src/core/scan/reconcile";
import { detectSubjects } from "../../src/core/subjects";

const fixture = (name: string) => readFileSync(new URL(`../fixtures/cards/${name}`, import.meta.url), "utf8");

describe("importCards on real notes", () => {
  it("Wasserfallmodell: quiz embed, single and multi-line cards", () => {
    const cards = importCards("Fächer/Info/Wasserfallmodell.md", fixture("wasserfallmodell.md"));
    expect(cards.map((c) => c.kind)).toEqual(["single", "single", "single", "multi", "single"]);
    expect(cards[0]!.quizEmbed).toBe("Fächer/👨‍💻 Informatik Systeme LK/quizzes/Wasserfallmodell/index.html");
    expect(cardToTasks(cards[0]!)).toEqual([]);
    expect(cards[3]!.question).toBe("Nenne je zwei Vor- und Nachteile des Wasserfallmodells.");
    expect(cards[3]!.answer.split("\n")).toHaveLength(2);
    expect(cards.every((c) => c.deck === "flashcards/Informatik-Systeme-LK/Software-Engineering/Wasserfallmodell")).toBe(true);
  });

  it("Preis vs Wert: schedules below single and multi-line cards", () => {
    const cards = importCards("p.md", fixture("preis-vs-wert.md"));
    expect(cards).toHaveLength(3);
    expect(cards.map((c) => c.schedules)).toEqual([
      [{ due: "2026-09-13", interval: 11, ease: 270 }],
      [{ due: "2026-09-17", interval: 15, ease: 290 }],
      [{ due: "2026-09-16", interval: 14, ease: 290 }],
    ]);
    expect(cards[0]!.answer).not.toContain("SR:");
  });

  it("Schaltalgebra: '==' inside a :: answer is no cloze", () => {
    const counts = countCards(importCards("s.md", fixture("schaltalgebra.md")));
    expect(counts.byKind.cloze).toBe(0);
    expect(counts.cards).toBeGreaterThan(0);
  });

  it("Das Inventar: multi-line answer with a nested list", () => {
    const cards = importCards("i.md", fixture("das-inventar.md"));
    const multi = cards.find((c) => c.kind === "multi")!;
    expect(multi.question).toBe("Wie ist ein **Inventar** gegliedert? (Grundschema)");
    expect(multi.answer).toContain("Reinvermögen (Eigenkapital)");
    expect(cards.every((c) => c.deck === "flashcards/WLR/LB1-Finanzwirtschaft/Inventur-und-Inventar/Inventar")).toBe(true);
  });

  it("keys: file + hash of the question, stable when the answer changes, unique for repeats", () => {
    const a = importCards("n.md", "#flashcards\n\nQ::A1\n\nQ::A2");
    expect(a[0]!.key).toBe(cardKey("n.md", "Q"));
    expect(a[1]!.key).toBe(`${cardKey("n.md", "Q")}~2`);
    expect(importCards("n.md", "#flashcards\n\nQ::anders")[0]!.key).toBe(a[0]!.key);
    expect(cardKey("m.md", "Q")).not.toBe(a[0]!.key);
  });
});

describe("tasks", () => {
  const [single, rev, cloze] = importCards(
    "n.md",
    "#flashcards/X\n\nVorne::Hinten\n\nLinks:::Rechts\n\nDie ==Zelle== hat einen ==Kern==.\n<!--SR:!2026-10-01,2,250!2026-10-02,5,250-->",
  );
  it("flashcard, reversed pair and cloze with gaps", () => {
    expect(cardToTasks(single!)).toMatchObject([{ type: "flashcard", payload: { front: "Vorne", back: "Hinten" }, source: "card", origin: { cardKey: single!.key } }]);
    const r = cardToTasks(rev!);
    expect(r.map((t) => t.payload)).toEqual([{ front: "Links", back: "Rechts" }, { front: "Rechts", back: "Links" }]);
    expect(new Set(r.map((t) => t.id)).size).toBe(2);
    expect(cardToTasks(cloze!, "2026-10-25")).toMatchObject([
      { type: "cloze", payload: { text: "Die {{0}} hat einen {{1}}.", gaps: [{ answer: "Zelle" }, { answer: "Kern" }] }, created: "2026-10-25" },
    ]);
  });

  it("seeds: the weakest sibling", () => {
    expect(cardSeed(cloze!)!.stability).toBe(2);
    expect(cardSeed(single!)).toBeNull();
  });
});

describe("FSRS seed (plan §5.3)", () => {
  it("stability ≈ interval, last review = due − interval, difficulty from ease", () => {
    const c = srToFsrs({ due: "2026-10-20", interval: 7, ease: 250 }, { now: new Date(2026, 9, 25, 12) });
    expect(c.stability).toBe(7);
    expect(c.due).toEqual(studyDayStart("2026-10-20"));
    expect(c.last_review).toEqual(studyDayStart("2026-10-13"));
    expect(c.state).toBe(State.Review);
    expect(c.scheduled_days).toBe(7);
    expect(c.elapsed_days).toBe(12);
    expect(c.difficulty).toBeGreaterThan(4);
    expect(c.difficulty).toBeLessThan(6);
  });
  it("interval 0 is still learning; ease maps monotonically into 1–10", () => {
    const c = srToFsrs({ due: "2026-10-08", interval: 0, ease: 230 });
    expect(c.state).toBe(State.Learning);
    expect(c.stability).toBe(0.5);
    expect(easeToDifficulty(130)).toBe(10);
    expect(easeToDifficulty(350)).toBe(1);
    expect(easeToDifficulty(500)).toBe(1);
    expect(easeToDifficulty(290)).toBeLessThan(easeToDifficulty(250));
  });
});

// Counts the whole dev vault (skipped where it doesn't exist). Run: npx vitest run tests/import -t "dev vault"
const DEV_VAULT = join(homedir(), "dev", "studied-u-dev-vault");
describe.skipIf(!existsSync(DEV_VAULT))("dev vault", () => {
  it("counts cards and schedules", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (name.startsWith(".")) continue;
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (name.endsWith(".md")) files.push(relative(DEV_VAULT, p));
      }
    };
    walk(DEV_VAULT);
    const subjects = detectSubjects(files, defaultSharedSettings(), { dataFolder: "Studied.u" });
    const all: ImportedCard[] = [];
    const blocks = [];
    let rawComments = 0;
    for (const f of files) {
      if (subjects.classify(f).kind !== "subject") continue;
      const text = readFileSync(join(DEV_VAULT, f), "utf8");
      rawComments += (text.match(/<!--SR:/g) ?? []).length;
      all.push(...importCards(f, text));
      blocks.push(...extractBlocks({ path: f, text, ...approximateSections(text) }).blocks);
    }
    const r = reconcile([], blocks);
    console.log("[dev vault blocks]", JSON.stringify({ blocks: blocks.length, flashcard: blocks.filter((b) => b.flashcard).length, candidates: r.counts.candidate }));
    const counts = countCards(all);
    console.log("[dev vault cards]", JSON.stringify({ ...counts, rawSrComments: rawComments }));
    expect(counts.cards).toBeGreaterThan(200);
    // Every SR comment in the subject notes was attached to a card.
    expect(all.filter((c) => c.schedules.length > 0).length).toBe(rawComments);
  });
});
