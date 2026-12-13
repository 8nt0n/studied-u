import { describe, expect, it } from "vitest";
import { createFakeStats } from "../fake/stats";
import { ancestors, breadcrumb, percent, selectedNode, selectedSubject, statGroups } from "./model";

describe("stats model", async () => {
  const vm = await createFakeStats(async () => 3).load();
  const info = selectedSubject(vm.subjects, undefined)!;

  it("picks subject and node with fallbacks", () => {
    expect(vm.reviewCount).toBe(3);
    expect(info.id).toBe("informatik-systeme-lk");
    expect(selectedSubject(vm.subjects, "biologie")!.name).toBe("Biologie");
    expect(selectedNode(info, undefined)!.label).toBe("Prozessmodellierung");
    expect(selectedNode(info, "nope")!.level).toBe("area");
    const scrum = selectedNode(info, "informatik-systeme-lk/software-engineering/Agile Methoden › Scrum")!;
    expect(scrum.statCount).toBe(2);
    expect(scrum.due).toBe(1);
    expect(breadcrumb(info, scrum.id)).toEqual(["Software-Engineering", "Agile Methoden", "Scrum"]);
    expect(ancestors(info.areas, scrum.id)).toHaveLength(3);
  });

  it("groups the panel list by child topic", () => {
    const se = info.areas.find((a) => a.label === "Software-Engineering")!;
    expect(statGroups(se).map((g) => g.label)).toEqual(["Agile Methoden", "UML", "Vorgehensmodelle"]);
    expect(statGroups(se).reduce((n, g) => n + g.stats.length, 0)).toBe(se.statCount);
    expect(percent(0.456)).toBe("46 %");
  });
});
