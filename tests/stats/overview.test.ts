import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AtomicStat } from "../../src/core/model/stat";
import { defaultSharedSettings } from "../../src/core/model/settings";
import { groupMastery, masteryOf, NO_MASTERY, retrievability, seedMastery } from "../../src/core/stats/mastery";
import { buildOverview, findNode, statsBelow, UNGROUPED_LABEL } from "../../src/core/stats/overview";
import { isAreaFolder, parseWordList, patchShared, renameSubject, setFolderExcluded, setSubjectHidden, subjectsForSettings } from "../../src/core/settings-ops";

const stat = (id: string, o: Partial<AtomicStat> = {}): AtomicStat => ({
  id,
  anchor: `su-${id}`,
  file: "Fächer/Info/1 A/n.md",
  text: `Stat ${id}`,
  kind: "begriff",
  tier: "core",
  sourceHash: "h",
  status: "active",
  created: "2026-10-01T00:00:00.000Z",
  subject: "info",
  area: "a",
  ...o,
});

describe("mastery", () => {
  const now = new Date("2026-10-25T12:00:00Z");
  it("follows R × depth and marks due cards", () => {
    expect(retrievability(0, 10)).toBe(1);
    expect(retrievability(10, 10)).toBeCloseTo(0.9, 2);
    const deep = masteryOf({ stability: 120, due: new Date("2026-12-01"), last_review: now }, now);
    expect(deep).toEqual({ mastery: 1, due: false });
    const weak = masteryOf({ stability: 1, due: new Date("2026-10-20"), last_review: new Date("2026-10-19") }, now);
    expect(weak.due).toBe(true);
    expect(weak.mastery).toBeGreaterThan(0);
    expect(weak.mastery).toBeLessThan(0.15);
  });

  it("seeds linked stats from the weakest card, others stay null", () => {
    const seeds = new Map([
      ["n.md#a", { stability: 30, due: new Date("2026-11-20"), last_review: new Date("2026-10-21") }],
      ["n.md#b", { stability: 2, due: new Date("2026-10-24"), last_review: new Date("2026-10-22") }],
      ["n.md#c", null],
    ]);
    const src = seedMastery({ "n.md#a": ["x", "y"], "n.md#b": ["y"], "n.md#c": ["z"] }, seeds, now);
    expect(src.get("x")!.due).toBe(false);
    expect(src.get("y")!.due).toBe(true);
    expect(src.get("x")!.mastery).toBeGreaterThan(src.get("y")!.mastery);
    expect(src.get("z")).toBeNull();
  });

  it("counts core double in groups", () => {
    expect(groupMastery([{ mastery: 1, tier: "core" }, { mastery: 0, tier: "detail" }])).toBeCloseTo(2 / 3);
    expect(groupMastery([])).toBe(0);
  });
});

describe("buildOverview", () => {
  const subjects = [
    { id: "info", name: "Informatik", emoji: "💻", areas: [{ id: "a", name: "Prozesse" }, { id: "b", name: "Leer" }] },
    { id: "bio", name: "Bio", hidden: true, areas: [] },
  ];
  const stats = [stat("s1"), stat("s2", { tier: "detail" }), stat("s3"), stat("s4", { area: undefined }), stat("s5", { status: "orphaned" }), stat("s6", { subject: "bio" })];
  const assignments = {
    s1: { subject: "info", area: "a", path: ["BPMN", "Gateways"] },
    s2: { subject: "info", area: "a", path: ["BPMN"] },
  };
  const mastery = { get: (id: string) => (id === "s1" ? { mastery: 0.6, due: true } : null) };
  const out = buildOverview({ subjects, stats, assignments, mastery });

  it("builds subject → area → topic path with counts, skipping hidden subjects, orphans and empty areas", () => {
    expect(out.map((s) => s.id)).toEqual(["info"]);
    const info = out[0]!;
    expect(info.statCount).toBe(4);
    expect(info.due).toBe(1);
    expect(info.areas.map((a) => a.label)).toEqual(["Prozesse", "Ohne Lernbereich"]);
    const area = info.areas[0]!;
    expect(area.children.map((c) => c.label)).toEqual(["BPMN", UNGROUPED_LABEL]);
    const bpmn = area.children[0]!;
    expect(bpmn.statCount).toBe(2);
    expect(bpmn.children[0]!.id).toBe("info/a/BPMN › Gateways");
    // s1 core 0.6 (×2) + s2 detail 0 → 1.2 / 3
    expect(bpmn.mastery).toBeCloseTo(0.4);
    expect(statsBelow(bpmn).map((s) => s.id)).toEqual(["s2", "s1"]);
    expect(findNode(info.areas, "info/a/BPMN › Gateways")?.stats[0]?.isNew).toBe(false);
  });

  it("works without any mastery source", () => {
    const o = buildOverview({ subjects, stats, assignments: {}, mastery: NO_MASTERY });
    expect(o[0]!.mastery).toBe(0);
    expect(o[0]!.areas[0]!.children.map((c) => c.label)).toEqual([UNGROUPED_LABEL]);
  });
});

describe("settings ops", () => {
  const files = readFileSync(new URL("../fixtures/dev-vault-files.txt", import.meta.url), "utf8").split("\n").filter(Boolean);
  const base = defaultSharedSettings();
  const area = "Fächer/👨‍💻 Informatik Systeme LK/KOLL";

  it("lists excluded Lernbereiche flagged instead of dropping them", () => {
    const s = setFolderExcluded(base, area, true);
    expect(s.excludedFolders).toContain(area);
    const info = subjectsForSettings(files, s).find((x) => x.id === "informatik-systeme-lk")!;
    expect(info.emoji).toBe("👨‍💻");
    expect(info.folderName).toBe("Informatik Systeme LK");
    expect(info.areas.find((a) => a.folder === area)?.excluded).toBe(true);
    expect(info.areas.filter((a) => a.excluded)).toHaveLength(1);
    expect(setFolderExcluded(s, area, false).excludedFolders).not.toContain(area);
    expect(isAreaFolder(base, area)).toBe(true);
    expect(isAreaFolder(base, "**/quizzes")).toBe(false);
    expect(isAreaFolder(base, "Fächer/media")).toBe(false);
  });

  it("renames and hides subjects without leaving empty overrides", () => {
    const r = renameSubject(base, "x", "  Info ");
    expect(r.subjects.x).toEqual({ name: "Info" });
    const h = setSubjectHidden(r, "x", true);
    expect(h.subjects.x).toEqual({ name: "Info", hidden: true });
    expect(setSubjectHidden(renameSubject(h, "x", ""), "x", false).subjects).toEqual({});
  });

  it("parses word lists and validates daily numbers", () => {
    expect(parseWordList("China, Taiwan\n\n\"Mao\",China")).toEqual(["China", "Taiwan", "\"Mao\""]);
    const p = patchShared(base, { dailyMinutes: 999, dayStart: "25:00", newStatsPerDay: 5 });
    expect(p.dailyMinutes).toBe(240);
    expect(p.dayStart).toBe(base.dayStart);
    expect(p.newStatsPerDay).toBe(5);
  });
});
