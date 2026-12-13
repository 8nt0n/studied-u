import { describe, expect, it } from "vitest";
import { generatedPayload } from "../../src/core/tasks/ai";
import { cleanText, decodeEntities, inlineMarkup } from "../../src/core/tasks/markup";
import { normalizeAnswer } from "../../src/core/tasks/text";

describe("task text markup", () => {
  it("decodes HTML entities from AI text", () => {
    expect(decodeEntities("Welche Bedeutung hat der d&uuml;nne, fl&auml;chige Bau? Gro&szlig;e Fl&auml;che")).toBe("Welche Bedeutung hat der dünne, flächige Bau? Große Fläche");
    expect(decodeEntities("A &rarr; B, 5&#8239;mm, &#x2264; 3, &amp;uuml;, &unknown;")).toBe("A → B, 5 mm, ≤ 3, ü, &unknown;");
  });

  it("styles bold, italic and code and drops stray tags", () => {
    expect(inlineMarkup("Was ist **Orgware**?")).toEqual([{ text: "Was ist " }, { text: "Orgware", strong: true }, { text: "?" }]);
    expect(inlineMarkup("eine *echt* gebrochene Funktion")).toEqual([{ text: "eine " }, { text: "echt", em: true }, { text: " gebrochene Funktion" }]);
    expect(inlineMarkup("Eingabe über `input()` ist ein String")).toEqual([{ text: "Eingabe über " }, { text: "input()", code: true }, { text: " ist ein String" }]);
    expect(inlineMarkup('<mark style="background-color: #f3ecf9"><b>BPMN</b></mark> und H<sub>2</sub>O')).toEqual([
      { text: "BPMN", strong: true },
      { text: " und H" },
      { text: "2", sub: true },
      { text: "O" },
    ]);
  });

  it("leaves stars that aren't emphasis alone", () => {
    for (const s of ["0..* bzw. * (beliebig viele)", "2*3*4 = 24", "x <y> z", "a * b"]) expect(inlineMarkup(s)).toEqual([{ text: s }]);
  });

  it("cleans AI payloads before they are stored, and graders compare decoded answers", () => {
    const { payload } = generatedPayload({ type: "mc", question: " Wie ist ein Chlorophyllmolek&uuml;l aufgebaut? ", options: ["Aus <b>vier</b> Ringen", "Mit Fetts&auml;uren"], correct: [0] } as never);
    expect(payload).toMatchObject({ question: "Wie ist ein Chlorophyllmolekül aufgebaut?", options: ["Aus vier Ringen", "Mit Fettsäuren"] });
    expect(cleanText("Zeile 1<br>Zeile 2")).toBe("Zeile 1 Zeile 2");
    expect(normalizeAnswer("Chlorophyllmolek&uuml;l")).toBe(normalizeAnswer("Chlorophyllmolekül"));
  });
});
