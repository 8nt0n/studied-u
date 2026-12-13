import { describe, expect, it } from "vitest";
import { createFakeServices } from "../../src/ui/fake";
import { fakeCalendar } from "../../src/ui/fake/calendar";
import { fakeNovember, fakeOctober, fakeSeptember } from "../../src/ui/fake/common";
import { fakeHome } from "../../src/ui/fake/home";

const services = createFakeServices({
  platform: "preview",
  resolveVaultPath: (p) => `vault:///${p}`,
  navigate: () => {},
});

describe("fake data", () => {
  it("lays the months out like Calendar.png (rows of 10, 31st day on row 3)", () => {
    expect(fakeSeptember.rows.map((r) => r.length)).toEqual([10, 10, 10]);
    expect(fakeOctober.rows.map((r) => r.length)).toEqual([10, 10, 11]);
    expect(fakeNovember.rows.map((r) => r.length)).toEqual([10, 10, 10]);
    expect(fakeOctober.rows.flat().map((d) => d.day)).toEqual(Array.from({ length: 31 }, (_, i) => i + 1));
    expect([fakeSeptember.score, fakeOctober.score, fakeNovember.score]).toEqual([84, 89, null]);
  });

  it("has exactly the special squares of the mockup", () => {
    const special = fakeOctober.rows
      .flat()
      .filter((d) => ["today", "exam", "grade-open"].includes(d.kind))
      .map((d) => `${d.day}:${d.kind}`);
    expect(special).toEqual(["2:grade-open", "14:grade-open", "24:today", "27:exam"]);
  });

  it("only references events that exist", () => {
    const ids = new Set(fakeCalendar.events.map((e) => e.id));
    for (const month of fakeCalendar.months) {
      for (const day of month.rows.flat()) for (const id of day.eventIds) expect(ids).toContain(id);
    }
    for (const u of fakeHome.sidebar.upcoming) expect(ids).toContain(u.eventId);
  });
});

describe("createFakeServices", () => {
  it("resolves icons inside the icon folder", () => {
    expect(services.iconUrl("fire_3d.png")).toBe("vault:///emojis/fire_3d.png");
    expect(services.iconUrl("fire_3d")).toBe("vault:///emojis/fire_3d.png");
    expect(services.resourceUrl("/Fächer/x.html")).toBe("vault:///Fächer/x.html");
  });

  it("switches the session to the 5-seconds-left state with toast=1", () => {
    expect(services.getSession().toast).toBeNull();
    expect(services.getSession({ toast: "1" }).toast?.secondsLeft).toBe(5);
  });

  it("hands out copies, so screens can't change the shared fake data", () => {
    const home = services.getHome();
    home.sidebar.streak.days = 0;
    expect(services.getHome().sidebar.streak.days).toBe(37);
  });
});

describe("fake Review/Stats/Settings services", () => {
  it("accepts and rejects proposals, and the main-device toggle locks the inbox", async () => {
    const s = createFakeServices({ platform: "preview", resolveVaultPath: (p) => p, navigate: () => {} });
    const before = await s.review.count();
    const vm = await s.review.load();
    const note = vm.notes[0]!;
    expect(await s.review.accept(note.file, [note.blocks[0]!.hash])).toEqual({ created: 2, stale: 0 });
    await s.review.reject(note.file, [note.blocks[1]!.hash]);
    expect(await s.review.count()).toBe(before - 2);
    expect((await s.stats.load()).reviewCount).toBe(before - 2);
    const r = await s.settings.setDevice({ isMainDevice: false });
    expect(r.error).toBeNull();
    expect((await s.review.load()).canWrite).toBe(false);
    await expect(s.review.accept(note.file)).rejects.toThrow();
    expect((await s.settings.setDevice({ dataFolder: "_x" })).error).toMatch(/must not start/);
  });
});
