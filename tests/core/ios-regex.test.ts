import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { compileTriggers } from "../../src/core/ai/triggers";
import { parseSpans } from "../../src/core/chat/text";
import { inlineMarkup } from "../../src/core/tasks/markup";
import { looksLikeMath } from "../../src/ui/tasks/calc";
import { splitMath } from "../../src/ui/tasks/model";

// iOS before 16.4 can't parse regex lookbehinds. One in a regex literal is a syntax error that stops the whole plugin
// from loading there, and the community directory's review fails on it. The checks they did are done in code now.

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|svelte|js|mjs)$/.test(name) ? [path] : [];
  });
}

describe("regexes without lookbehinds (iOS before 16.4)", () => {
  it("has none in the plugin source", () => {
    const src = fileURLToPath(new URL("../../src", import.meta.url));
    const hits = sourceFiles(src).filter((path) => /\(\?<[=!]/.test(readFileSync(path, "utf8")));
    expect(hits).toEqual([]);
  });

  it("keeps stars inside words and products out of italics", () => {
    const italic = (s: string) => inlineMarkup(s).filter((r) => r.em).map((r) => r.text);
    expect(italic("a *b* c")).toEqual(["b"]);
    expect(italic("x*y* und 2*3*4")).toEqual([]);
    expect(italic("\\*a*")).toEqual([]);
    expect(italic("𝑥*a*")).toEqual([]); // a letter outside the BMP before the star
    expect(inlineMarkup("**a** *b*")).toEqual([{ strong: true, text: "a" }, { text: " " }, { em: true, text: "b" }]);
  });

  it("only reads $…$ as chat maths when no word, backslash or $ comes right before it", () => {
    const kinds = (s: string) => parseSpans(s).map((span) => span.t);
    expect(kinds("5$ und 10$")).toEqual(["text"]);
    expect(kinds("x$y$")).toEqual(["text"]);
    expect(kinds("\\$x$")).toEqual(["text"]);
    expect(kinds("a $x$ b")).toEqual(["text", "math", "text"]);
    expect(kinds("**a**$x$")).toEqual(["bold", "math"]);
  });

  it("treats \\$ in task text as a dollar sign", () => {
    expect(splitMath("\\$x$")).toEqual([{ kind: "text", text: "$x$" }]);
    expect(splitMath("$a\\$")).toEqual([{ kind: "text", text: "$a$" }]);
    expect(splitMath("a $x^2$ b")).toEqual([
      { kind: "text", text: "a " },
      { kind: "math", tex: "x^2", display: false },
      { kind: "text", text: " b" },
    ]);
  });

  it("still tells formulas from prose and finds trigger words only as whole words", () => {
    expect(looksLikeMath("\\frac{a}{b} = 2")).toBe(true);
    expect(looksLikeMath("Rechne x = 2")).toBe(false);
    const triggers = compileTriggers(["test"]);
    expect(triggers.find("ein test!")).toBe("test");
    expect(triggers.find("Kontest")).toBeNull();
  });
});
