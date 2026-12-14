import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { detectLang } from "../../src/core/i18n/detect";
import { answerLang, contentLang, setSubjectLangs, systemIn } from "../../src/core/i18n/ai";
import { spokenWords, wordGap } from "../../src/core/podcast/words";
import { DICTS, formatNumber, LANGS, monthName, resolveLang, setLang, tr, weekdayName } from "../../src/core/i18n";

/** Every literal key passed to tr()/trk() in src. */
function keysInSrc(): Set<string> {
  const keys = new Set<string>();
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|svelte)$/.test(name) && !name.endsWith(".test.ts")) {
        for (const m of readFileSync(p, "utf8").matchAll(/\btrk?\(\s*("(?:[^"\\]|\\.)*")/g)) keys.add(JSON.parse(m[1]!) as string);
      }
    }
  };
  walk("src");
  return keys;
}

const placeholders = (s: string) => new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));

describe("translations", () => {
  const keys = keysInSrc();

  it("finds the texts in src", () => {
    expect(keys.size).toBeGreaterThan(500);
  });

  for (const [lang, dict] of Object.entries(DICTS)) {
    it(`${lang} has every text, with the same placeholders`, () => {
      const missing = [...keys].filter((k) => !dict[k]);
      expect(missing, `missing in ${lang}.json`).toEqual([]);
      const stale = Object.keys(dict).filter((k) => !keys.has(k));
      expect(stale, `not used anymore (${lang}.json)`).toEqual([]);
      const wrong = [...keys].filter((k) => {
        const want = placeholders(k);
        const got = placeholders(dict[k]!);
        return want.size !== got.size || [...want].some((p) => !got.has(p));
      });
      expect(wrong, `placeholders differ (${lang}.json)`).toEqual([]);
      const forms = [...keys].filter((k) => k.includes("|") && dict[k]!.split("|").length !== (lang === "zh" ? 1 : 2));
      expect(forms, `plural forms (${lang}.json): ${lang === "zh" ? "one" : "two"} per text`).toEqual([]);
    });
  }
});

describe("tr", () => {
  afterEach(() => setLang("en"));

  it("falls back to English and fills placeholders", () => {
    expect(tr("Nothing planned for {name}.", { name: "Bio" })).toBe("Nothing planned for Bio.");
    expect(tr("{n} note|{n} notes", { n: 1 })).toBe("1 note");
    expect(tr("{n} note|{n} notes", { n: 2 })).toBe("2 notes");
    expect(tr("{missing} stays", {})).toBe("{missing} stays");
    expect(tr("a{x}b", { x: null })).toBe("ab");
  });

  it("uses the language's plural rules and number format", () => {
    setLang("fr");
    expect(tr("{n} note|{n} notes", { n: 0 })).toBe("0 note");
    setLang("de");
    expect(tr("{n} note|{n} notes", { n: 0 })).toBe("0 Notizen");
    expect(formatNumber(1.5)).toBe("1,5");
    expect(formatNumber(2026)).toBe("2026");
  });

  it("names months and weekdays in the language", () => {
    setLang("de");
    expect(monthName(3)).toBe("März");
    expect(weekdayName(1)).toBe("Montag");
    setLang("en");
    expect(weekdayName(0)).toBe("Sunday");
    expect(monthName(12, "short")).toBe("Dec");
  });

  it("resolves the setting", () => {
    expect(resolveLang("auto", "de")).toBe("de");
    expect(resolveLang("auto", "zh-TW")).toBe("zh");
    expect(resolveLang("auto", "ja")).toBe("en");
    expect(resolveLang("fr", "de")).toBe("fr");
    expect(resolveLang(undefined, undefined)).toBe("en");
    expect(LANGS).toContain("zh");
  });
});

describe("detectLang", () => {
  it("tells the languages of note text apart", () => {
    expect(detectLang("Die Fotosynthese ist der Prozess, bei dem Pflanzen mit Licht aus Wasser und CO2 Zucker herstellen.")).toBe("de");
    expect(detectLang("Photosynthesis is the process by which plants use light to make sugar from water and carbon dioxide.")).toBe("en");
    expect(detectLang("La fotosíntesis es el proceso por el que las plantas usan la luz para producir azúcar con agua y dióxido de carbono.")).toBe("es");
    expect(detectLang("La photosynthèse est le processus par lequel les plantes utilisent la lumière pour produire du sucre avec de l'eau.")).toBe("fr");
    expect(detectLang("La fotosintesi è il processo con cui le piante usano la luce per produrre zucchero dall'acqua e dall'anidride carbonica.")).toBe("it");
    expect(detectLang("光合作用是植物利用光能把水和二氧化碳转化为糖的过程。")).toBe("zh");
    expect(detectLang("x = 3")).toBeUndefined();
  });
});

describe("spokenWords", () => {
  it("keeps words between spaces, and splits Chinese per character", () => {
    expect(spokenWords("Die Zelle, kurz gesagt.")).toEqual(["Die", "Zelle,", "kurz", "gesagt."]);
    expect(spokenWords("“光合作用”是 DNA 的过程。")).toEqual(["“光", "合", "作", "用”", "是", "DNA", "的", "过", "程。"]);
    expect(wordGap("光", "合")).toBe("");
    expect(wordGap("是", "DNA")).toBe(" ");
  });
});

describe("AI language", () => {
  afterEach(() => {
    setLang("en");
    setSubjectLangs({});
  });

  it("keeps German prompts as they are and overrides the language otherwise", () => {
    expect(systemIn("Feedback: German, du-form.", "de")).toBe("Feedback: German, du-form.");
    expect(systemIn("Feedback: German, du-form.", "zh")).toContain("Write every text in Simplified Chinese");
  });

  it("answers in the subject's language, else the app's", () => {
    setLang("fr");
    setSubjectLangs({ englisch: { language: "en" }, biologie: { name: "Bio" } });
    expect(answerLang("englisch")).toBe("en");
    expect(answerLang("biologie")).toBe("fr");
    expect(answerLang()).toBe("fr");
  });

  it("makes content in the subject's language, else the notes', else the app's", () => {
    setLang("it");
    setSubjectLangs({ englisch: { language: "en" } });
    const german = "Die Zelle ist die kleinste Einheit des Lebens, und sie hat eine Membran, die den Inhalt von der Umgebung trennt.";
    expect(contentLang("englisch", german)).toBe("en");
    expect(contentLang("biologie", german)).toBe("de");
    expect(contentLang("biologie", "x = 3")).toBe("it");
  });
});
