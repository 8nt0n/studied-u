import { describe, expect, it } from "vitest";
import { parseSrNote, parseSrSchedules } from "../../src/core/scan/sr-cards";

const note = [
  "# Titel",
  "Normaler Text mit A == B ist kein Cloze.",
  "",
  "#flashcards/Fach/Thema",
  "",
  "Frage eins::Antwort eins",
  "<!--SR:!2026-10-09,1,230-->",
  "",
  "Frage zwei:::Antwort zwei <!--SR:!2026-10-01,3,250!2026-10-05,7,270-->",
  "",
  "Mehrzeilige Frage",
  "über zwei Zeilen",
  "?",
  "- Punkt 1",
  "- Punkt 2",
  "<!--SR:!2026-09-13,11,270-->",
  "",
  "Umgekehrt",
  "??",
  "Antwort",
  "",
  "#flashcards/Fach/Anderes",
  "",
  "Die ==Mitochondrien== sind die ==1;;Kraftwerke;;Energie== der Zelle.",
  "<!--SR:!2026-10-02,2,250!2026-10-03,4,250-->",
  "",
  "```",
  "code::nicht",
  "```",
].join("\n");

describe("parseSrNote", () => {
  const parsed = parseSrNote(note);

  it("detects the flashcard note and tags", () => {
    expect(parsed.isFlashcardNote).toBe(true);
    expect(parsed.tags.map((t) => t.tag)).toEqual(["flashcards/Fach/Thema", "flashcards/Fach/Anderes"]);
  });

  it("parses all card kinds with line ranges", () => {
    expect(parsed.cards.map((c) => [c.kind, c.startLine, c.endLine])).toEqual([
      ["single", 5, 6],
      ["singleReversed", 8, 8],
      ["multi", 10, 15],
      ["multiReversed", 17, 19],
      ["cloze", 23, 24],
    ]);
  });

  it("reads question, answer, deck and schedules", () => {
    const [one, two, multi, rev, cloze] = parsed.cards;
    expect(one).toMatchObject({ question: "Frage eins", answer: "Antwort eins", deck: "flashcards/Fach/Thema" });
    expect(one!.schedules).toEqual([{ due: "2026-10-09", interval: 1, ease: 230 }]);
    expect(two!.answer).toBe("Antwort zwei");
    expect(two!.schedules).toHaveLength(2);
    expect(multi!.question).toBe("Mehrzeilige Frage\nüber zwei Zeilen");
    expect(multi!.answer).toBe("- Punkt 1\n- Punkt 2");
    expect(multi!.schedules[0]!.interval).toBe(11);
    expect(rev!.schedules).toEqual([]);
    expect(cloze!.deck).toBe("flashcards/Fach/Anderes");
    expect(cloze!.clozes).toEqual([{ answer: "Mitochondrien" }, { answer: "Kraftwerke", hint: "Energie" }]);
    expect(cloze!.question).toBe("Die [...] sind die [...] der Zelle.");
    expect(cloze!.answer).toBe("Die Mitochondrien sind die Kraftwerke der Zelle.");
  });

  it("ignores notes without a flashcard tag", () => {
    expect(parseSrNote("Frage::Antwort").cards).toEqual([]);
    expect(parseSrNote("#flashcardsX\nFrage::Antwort").isFlashcardNote).toBe(false);
  });

  it("accepts frontmatter tags", () => {
    expect(parseSrNote("---\ntags:\n  - flashcards/Bio\n---\nQ::A").cards[0]?.deck).toBe("flashcards/Bio");
    expect(parseSrNote("Q::A", { frontmatterTags: ["#flashcards"] }).cards[0]?.deck).toBe("flashcards");
  });

  it("cards above the first tag get the note's first deck", () => {
    expect(parseSrNote("Q::A\n\n#flashcards/X").cards[0]?.deck).toBe("flashcards/X");
  });

  it("a single-line card wins over == in the answer", () => {
    const c = parseSrNote("#flashcards\n\nDe Morgan?::NAND == OR mit ==, ok").cards;
    expect(c.map((x) => x.kind)).toEqual(["single"]);
  });

  it("parses schedules", () => {
    expect(parseSrSchedules("<!--SR:!2026-10-08,0,230-->")).toEqual([{ due: "2026-10-08", interval: 0, ease: 230 }]);
    expect(parseSrSchedules("nothing")).toEqual([]);
  });
});
