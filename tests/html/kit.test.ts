import { describe, expect, it } from "vitest";
import { assetRefs, bytesToBase64, inlineAssets, inlineQuizFiles, resolveAsset } from "../../src/core/html/assets";
import { kitScript, KIT_CSS, QUIZ_CSP, wrapQuiz } from "../../src/core/html/kit";
import type { Task } from "../../src/core/model/task";
import { gradeTask } from "../../src/core/tasks/grade";

interface Kit {
  SU: Record<string, (...a: unknown[]) => unknown> & { seed: string };
  posted: Record<string, unknown>[];
}

/** Runs the kit script against a stub window/document (the logic only; the DOM parts run in the PC check). */
function runKit(seed = "seed", data = '{"boxes":[1,2,3]}'): Kit {
  const posted: Record<string, unknown>[] = [];
  const win: Record<string, unknown> = { addEventListener: () => {}, parent: { postMessage: (m: Record<string, unknown>) => posted.push(m) } };
  const doc = { addEventListener: () => {}, getElementById: (id: string) => (id === "su-data" ? { textContent: data } : null) };
  new Function("window", "document", kitScript(seed))(win, doc);
  return { SU: win.SU as Kit["SU"], posted };
}

describe("wrapQuiz", () => {
  it("puts CSP, theme and kit before anything of the quiz", () => {
    const out = wrapQuiz('\uFEFF<!DOCTYPE html>\n<html lang="de"><head><script>evil()</script></head><body>x</body></html>', { seed: "s1" });
    expect(out.startsWith(`<!doctype html><meta http-equiv="Content-Security-Policy" content="${QUIZ_CSP}">`)).toBe(true);
    expect(out.indexOf('id="su-kit"')).toBeLessThan(out.indexOf("evil()"));
    expect(out).not.toMatch(/<!DOCTYPE html>\n/);
    expect(out).toContain('<html lang="de">');
    expect(QUIZ_CSP).toContain("default-src 'none'");
    expect(QUIZ_CSP).toContain("img-src data:");
    expect(QUIZ_CSP).not.toMatch(/https?:|\*/);
  });

  it("escapes the seed and font CSS so nothing breaks out of its element", () => {
    const out = wrapQuiz("<p>x</p>", { seed: "</script><b>", fontCss: "@font-face{}</style><b>" });
    expect(out).not.toContain("</script><b>");
    expect(out).toContain("\\u003c/script>");
    expect(out).toContain("<\\/style><b>");
    expect(out.match(/<\/script>/g)).toHaveLength(1);
  });

  it("the kit itself has no closing script tag and no network words", () => {
    const js = kitScript("x");
    expect(js).not.toMatch(/<\/script/i);
    expect(js + KIT_CSS).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|import\s*\(|https?:\/\//);
  });
});

describe("SU kit", () => {
  it("records items, the first try per key counts, total finishes the quiz", () => {
    const { SU, posted } = runKit();
    SU.total!(3);
    expect(SU.item!("a", true, "box1")).toBe(true);
    expect(SU.item!("a", false, "box1")).toBe(false);
    SU.item!("b", false, "box2");
    expect(posted.at(-1)).toEqual({ type: "studiedu:result", correct: 1, total: 3, done: false, items: [{ stat: "a", correct: true }, { stat: "b", correct: false }] });
    SU.item!(null, true);
    expect(posted.at(-1)).toMatchObject({ correct: 2, total: 3, done: true });
    expect(SU.item!("c", true)).toBe(false);
    expect(posted).toHaveLength(3);
  });

  it("done without a total, data block", () => {
    const { SU, posted } = runKit();
    SU.done!();
    expect(posted).toHaveLength(0);
    SU.item!("a", true);
    expect(posted.at(-1)).toMatchObject({ correct: 1, total: 1, done: false });
    SU.done!();
    expect(posted.at(-1)).toMatchObject({ done: true });
    expect(SU.data!()).toEqual({ boxes: [1, 2, 3] });
    expect(() => SU.data!("nope")).toThrow(/nope/);
  });

  it("shuffles by seed", () => {
    const a = runKit("same").SU.shuffle!([1, 2, 3, 4, 5, 6, 7, 8]);
    const b = runKit("same").SU.shuffle!([1, 2, 3, 4, 5, 6, 7, 8]);
    const c = runKit("other").SU.shuffle!([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    expect([...(a as number[])].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("matches typed answers with umlauts, hyphens and one typo", () => {
    const { SU } = runKit();
    expect(SU.matches!("golgi vesikel", ["Golgi-Vesikel"])).toBe(true);
    expect(SU.matches!("Kernhuelle", "Kernhülle")).toBe(true);
    expect(SU.matches!("Mitochondirum", ["Mitochondrium"])).toBe(true);
    expect(SU.matches!("Mitochondien", ["Mitochondrium"])).toBe(false);
    expect(SU.matches!("ER", ["ER"])).toBe(true);
    expect(SU.matches!("EB", ["ER"])).toBe(false);
    expect(SU.matches!("  ", ["x"])).toBe(false);
  });

  it("reads numbers the German way", () => {
    const { SU } = runKit();
    expect(SU.number!("1,5")).toBe(1.5);
    expect(SU.number!("−2")).toBe(-2);
    expect(SU.number!("x = 3/4")).toBe(0.75);
    expect(SU.number!("f(2)=1,25")).toBe(1.25);
    expect(SU.number!("1.000 €")).toBe(1000);
    expect(SU.number!("12 m/s")).toBe(12);
    expect(SU.number!("abc")).toBeNaN();
    expect(SU.close!(0.33, 1 / 3, 0.01)).toBe(true);
    expect(SU.close!(0.3, 1 / 3, 0.01)).toBe(false);
  });

  it("formats simple maths", () => {
    const { SU } = runKit();
    expect(SU.math!("f(x) = 2x^3 - x_1 * 4")).toBe("f(x) = 2x<sup>3</sup> − x<sub>1</sub> · 4");
    expect(SU.math!("x^{n-1} <= pi")).toBe("x<sup>n−1</sup> ≤ π");
    expect(SU.math!("<b>")).toBe("&lt;b&gt;");
  });
});

describe("quiz files", () => {
  const html = `<img src="zelle.webp"><div style="background:url(img/a.png)"></div>
<script type="application/json" id="su-data">{"image": "zelle.webp", "label": "Bild zelle.png", "x": "https://x.org/a.png"}</script>
<img src='../up.png'><img src="data:image/png;base64,AA"><a href="#a.png">`;

  it("finds relative file names everywhere", () => {
    expect(assetRefs(html)).toEqual(["zelle.webp", "Bild zelle.png", "../up.png", "img/a.png"]);
  });

  it("resolves inside the folder only", () => {
    expect(resolveAsset("Studied.u/packs/p", "img/./a.png")).toBe("Studied.u/packs/p/img/a.png");
    expect(resolveAsset("Studied.u/packs/p", "../q/b.png")).toBe("Studied.u/packs/q/b.png");
    expect(resolveAsset("Studied.u/packs/p", "../q/b.png", "Studied.u/packs/p")).toBeNull();
    expect(resolveAsset("p", "Zelle%20Tier.png", "p")).toBe("p/Zelle Tier.png");
    expect(resolveAsset("", "../a.png")).toBeNull();
  });

  it("inlines only files that exist", async () => {
    const out = await inlineQuizFiles(html, "Studied.u/packs/p/quiz.html", async (path) =>
      path === "Studied.u/packs/p/zelle.webp" ? new Uint8Array([1, 2, 3]) : path.endsWith("img/a.png") ? new Uint8Array([255]) : null,
    );
    expect(out).toContain('<img src="data:image/webp;base64,AQID">');
    expect(out).toContain('"image": "data:image/webp;base64,AQID"');
    expect(out).toContain('url("data:image/png;base64,/w==")');
    expect(out).toContain('"Bild zelle.png"');
    expect(out).toContain("'../up.png'");
    expect(inlineAssets("<p>", new Map())).toBe("<p>");
  });

  it("base64 like Buffer", () => {
    for (const n of [0, 1, 2, 3, 4, 5, 6000, 12289]) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + 11) & 255);
      expect(bytesToBase64(bytes)).toBe(Buffer.from(bytes).toString("base64"));
    }
  });
});

describe("html grading with items", () => {
  const task = { id: "h1", type: "html", level: 1, statIds: ["a", "b", "c"], estSeconds: 60, payload: { html: "<p>" } } as unknown as Task;

  it("each stat gets its own items; stats without items get the score; foreign stats only count for the score", () => {
    const r = gradeTask(task, {
      type: "html",
      correct: 3,
      total: 5,
      items: [
        { stat: "a", correct: true },
        { stat: "a", correct: false },
        { stat: "b", correct: true },
        { stat: "zz", correct: true },
        { stat: "", correct: false },
      ],
    });
    expect(r.score).toBe(0.6);
    expect(r.parts).toEqual({ a: 0.5, b: 1, c: 0.6 });
  });

  it("old quizzes without items keep the overall score for every stat", () => {
    expect(gradeTask(task, { type: "html", correct: 1, total: 2 }).parts).toEqual({ a: 0.5, b: 0.5, c: 0.5 });
  });
});
