import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { defaultSharedSettings } from "../../src/core/model/settings";
import { detectSubjects, slugify, splitLeadingEmoji } from "../../src/core/subjects";

// File list of ~/dev/studied-u-dev-vault (paths only), see tests/fixtures/dev-vault-files.txt.
const files = readFileSync(new URL("../fixtures/dev-vault-files.txt", import.meta.url), "utf8").split("\n").filter(Boolean);

describe("names", () => {
  it("strips leading emoji incl. flags, ZWJ sequences, keycaps", () => {
    expect(splitLeadingEmoji("🇩🇪 Deutsch")).toEqual({ emoji: "🇩🇪", name: "Deutsch" });
    expect(splitLeadingEmoji("👨‍💻 Informatik Systeme LK")).toEqual({ emoji: "👨‍💻", name: "Informatik Systeme LK" });
    expect(splitLeadingEmoji("🏛️ Geschichte")).toEqual({ emoji: "🏛️", name: "Geschichte" });
    expect(splitLeadingEmoji("1️⃣ Prozessmodellierung")).toEqual({ emoji: "1️⃣", name: "Prozessmodellierung" });
    expect(splitLeadingEmoji("1 - Grundlagen")).toEqual({ name: "1 - Grundlagen" });
    expect(splitLeadingEmoji("Kunst")).toEqual({ name: "Kunst" });
  });

  it("slugifies", () => {
    expect(slugify("Informatik Systeme LK")).toBe("informatik-systeme-lk");
    expect(slugify("1. Ökologie")).toBe("1-oekologie");
    expect(slugify("Die Großen Entwürfe der Ethik")).toBe("die-grossen-entwuerfe-der-ethik");
    expect(slugify("TÜ_s")).toBe("tue-s");
  });
});

describe("detectSubjects on the dev vault", () => {
  const settings = defaultSharedSettings();
  const idx = detectSubjects(files, settings);

  it("finds the subject folders", () => {
    expect(idx.subjects.map((s) => `${s.emoji} ${s.name} = ${s.id}`)).toEqual([
      "🧬 Biologie = biologie",
      "🇩🇪 Deutsch = deutsch",
      "📖 Englisch = englisch",
      "🌍 Ethik = ethik",
      "🏛️ Geschichte = geschichte",
      "👨‍💻 Informatik Systeme LK = informatik-systeme-lk",
      "🧮 Mathe LK = mathe-lk",
      "💵 WLR = wlr",
    ]);
  });

  it("finds Lernbereiche", () => {
    const inf = idx.byId("informatik-systeme-lk")!;
    expect(inf.folder).toBe("Fächer/👨‍💻 Informatik Systeme LK");
    expect(inf.areas.map((a) => a.name)).toEqual(["Prozessmodellierung", "Software-Engineering", "Klasse 11 - alt", "KOLL"]);
    expect(idx.byId("deutsch")!.areas.map((a) => a.id)).toEqual(["lb-1-sprache-und-gesellschaft", "lb-2-meinungen-und-diskurse"]);
  });

  it("classifies notes", () => {
    expect(idx.classify("Fächer/👨‍💻 Informatik Systeme LK/2️⃣ Software-Engineering/Spiralmodell.md")).toEqual({
      kind: "subject",
      subject: "informatik-systeme-lk",
      area: "software-engineering",
    });
    expect(idx.classify("Fächer/🧬 Biologie/Organisatorisches.md")).toEqual({ kind: "subject", subject: "biologie" });
    expect(idx.classify("Fächer/Studied.u/Studied.u Plugin Plan.md")).toEqual({ kind: "excluded" });
    expect(idx.classify("Excalidraw/Drawing.excalidraw.md")).toEqual({ kind: "excluded" });
    expect(idx.classify("copilot/copilot-conversations/chat.md")).toEqual({ kind: "excluded" });
    expect(idx.classify("Studied.u/Events/2026-10-26 Test.md")).toEqual({ kind: "excluded" });
    expect(idx.classify("emojis/fire_3d.png")).toEqual({ kind: "other" });
  });

  it("lists unassigned notes", () => {
    expect(idx.unassigned).toEqual([
      "Fächer/Kunst.md",
      "Fächer/Ullmann - Experiment-DD.md",
      "Montesquieu Vom geist der Gesetze - Lehrbuch.md",
      "OCR.md",
      "Ullmann - AA Canaletto.md",
    ]);
  });

  it("applies overrides and assignments", () => {
    const s = defaultSharedSettings();
    s.subjects = { "informatik-systeme-lk": { name: "Informatik", color: "#4af" }, wlr: { hidden: true } };
    s.assignments = { "Montesquieu Vom geist der Gesetze - Lehrbuch.md": "ethik", "Fächer/Kunst.md": "nope" };
    s.excludedFolders.push("Fächer/🧮 Mathe LK/TÜ_s");
    const i = detectSubjects(files, s, { dataFolder: "Data" });
    expect(i.byId("informatik-systeme-lk")).toMatchObject({ name: "Informatik", color: "#4af" });
    expect(i.byId("wlr")!.hidden).toBe(true);
    expect(i.classify("Fächer/💵 WLR/x.md")).toEqual({ kind: "excluded" });
    expect(i.classify("Montesquieu Vom geist der Gesetze - Lehrbuch.md")).toEqual({ kind: "subject", subject: "ethik" });
    expect(i.unassigned).toContain("Fächer/Kunst.md"); // unknown subject id → stays unassigned
    expect(i.byId("mathe-lk")!.areas.map((a) => a.name)).toEqual(["1 - Grundlagen der Differentialrechnung"]);
    expect(i.classify("Data/x.md")).toEqual({ kind: "excluded" });
  });
});

describe("quizzes are no Lernbereich", () => {
  it("excludes every folder called quizzes by default (\"**/quizzes\")", () => {
    const paths = ["Fächer/👨‍💻 Info/quizzes/Spiralmodell/notes.md", "Fächer/👨‍💻 Info/2️⃣ SE/quizzes/X/a.md", "Fächer/👨‍💻 Info/2️⃣ SE/Note.md", "Fächer/👨‍💻 Info/2️⃣ SE/quizzes.md"];
    const idx = detectSubjects(paths, defaultSharedSettings());
    expect(idx.subjects[0]!.areas.map((a) => a.name)).toEqual(["SE"]);
    expect(paths.map((p) => idx.classify(p).kind)).toEqual(["excluded", "excluded", "subject", "subject"]);
  });
});
