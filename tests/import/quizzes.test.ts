import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isQuizIndexPath, parseQuizHtml, parseQuizTerms, quizToLabelPayload, quizToLabelTask } from "../../src/core/import/quizzes";

const html = (name: string) => readFileSync(new URL(`../fixtures/quizzes/${name}/index.html`, import.meta.url), "utf8");
const QUIZZES = ["Spiralmodell", "V-Modell", "Wasserfallmodell", "Mikroskop", "Pflanzenzelle", "Tierzelle"];

describe("label quizzes", () => {
  it.each(QUIZZES)("%s parses into a label task", (name) => {
    const q = parseQuizHtml(html(name));
    expect(q.image).toBe("main.png");
    expect(q.terms.length).toBeGreaterThanOrEqual(5);
    const path = `Fächer/X/quizzes/${name}/index.html`;
    const task = quizToLabelTask(path, html(name));
    expect(task.type).toBe("label");
    expect(task.payload.image).toBe(`Fächer/X/quizzes/${name}/main.png`);
    expect(task.payload.boxes).toHaveLength(q.terms.length);
    for (const b of task.payload.boxes) {
      for (const v of [b.x, b.y, b.w, b.h]) expect(v).toBeGreaterThanOrEqual(0);
      expect(b.x + b.w).toBeLessThanOrEqual(1.0001);
      expect(b.y + b.h).toBeLessThanOrEqual(1.0001);
    }
    expect(task.payload.choices).toEqual(q.terms.map((t) => t.name));
    expect(task.id).toBe(quizToLabelTask(path, html(name)).id);
  });

  it("Mikroskop: exact first box and title", () => {
    const p = quizToLabelPayload("Fächer/🧬 Biologie/quizzes/Mikroskop/index.html", html("Mikroskop"));
    expect(p.title).toBe("Mikroskop");
    expect(p.boxes[0]).toEqual({ x: 0.42, y: 0.02, w: 0.16, h: 0.05, answer: "Okular" });
    expect(p.boxes.at(-1)!.answer).toBe("Mikroskop-Fuß");
    expect(p.boxes.find((b) => b.answer === "Lichtquelle")!.y).toBe(0.715);
  });

  it("Spiralmodell: names with commas", () => {
    expect(parseQuizTerms(html("Spiralmodell"))[1]!.name).toBe("Beurteilen von Alternativen, Risikoanalyse");
  });

  it("tolerates other key orders and quote styles", () => {
    expect(parseQuizTerms(`let terms = [{left:'1%', 'name': 'A', height: 2, width: "3%", top: "4%"}, {name: "kaputt"}];`)).toEqual([
      { name: "A", top: 4, left: 1, width: 3, height: 2 },
    ]);
    expect(parseQuizTerms("<html>no quiz</html>")).toEqual([]);
  });

  it("recognizes quiz paths", () => {
    expect(isQuizIndexPath("Fächer/🧬 Biologie/quizzes/Mikroskop/index.html")).toBe(true);
    expect(isQuizIndexPath("Fächer/🧬 Biologie/Mikroskop/index.html")).toBe(false);
  });
});
