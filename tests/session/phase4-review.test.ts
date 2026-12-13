import { describe, expect, it } from "vitest";
import type { Task } from "../../src/core/model/task";
import { planTestPrep } from "../../src/core/session/testprep";
import { card, mc, settings, stat } from "./helpers";

// Phase 4 review regressions.
describe("Test-Prep review fixes", () => {
  it("the day before an exam whose scope was never practised still plans a session (no empty Test-Prep)", () => {
    const stats = [stat("a", "info", null), stat("b", "info", null)];
    const tasks: Task[] = stats.flatMap((s) => [mc(`m0-${s.id}`, [s.id], 40, 0), card(`c1-${s.id}`, [s.id], 30, 1)]);
    const p = planTestPrep({
      day: "2026-11-01",
      exam: { id: "2026-11-02 X", date: "2026-11-02", subject: "info", scope: ["a", "b"] },
      stats,
      tasks: { info: tasks },
      settings: { ...settings, testPrepMinDays: 1 },
    });
    expect(p.daysLeft).toBe(1);
    expect(p.plan?.items.length ?? 0).toBeGreaterThan(0);
  });
});

describe("Repeatly offline lesson", () => {
  it("takes the anchored block plus the unanchored blocks that follow it under the same heading", async () => {
    const { explainSource } = await import("../../src/core/session/extras");
    const b = (text: string, anchor?: string, h = ["3.1.4 Raidlevel"]) => ({ text, headingPath: h, ...(anchor ? { anchor } : {}) });
    const blocks = [
      b("RAID 1 text", "su-a"),
      b("**RAID 5 (Striping + Parität)**", "su-b"),
      b("Idee: schnell + sicherer"),
      b("mind. 3 Festplatten"),
      b("**RAID 6**", "su-c"),
      b("other"),
    ];
    const src = explainSource("x/3.1 RAID.md", blocks, "su-b")!;
    expect(src.text).toContain("RAID 5");
    expect(src.text).toContain("Idee: schnell");
    expect(src.text).toContain("mind. 3 Festplatten");
    expect(src.text).not.toContain("RAID 6");
    expect(src.headingPath).toEqual(["3.1.4 Raidlevel"]);
    // stops at a new heading too
    const h = explainSource("f.md", [b("A", "su-a"), b("next section", undefined, ["Other"])], "su-a")!;
    expect(h.text).toBe("A");
    expect(explainSource("f.md", blocks, "su-missing")).toBeNull();
  });
});

describe("offline lesson time", () => {
  it("leaves enough time to read the note text (≥ 30 s, ~120 words a minute)", async () => {
    const { offlineExplainTask } = await import("../../src/core/session/extras");
    const text = Array.from({ length: 100 }, (_, i) => `w${i}`).join(" ");
    const t = offlineExplainTask({ id: "s", text: "S" }, { file: "a.md", headingPath: [], text });
    expect(t.estSeconds).toBeGreaterThanOrEqual(50);
    expect(offlineExplainTask({ id: "s", text: "S" }, null).estSeconds).toBe(30);
  });
});
