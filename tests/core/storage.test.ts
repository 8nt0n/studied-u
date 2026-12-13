import { describe, expect, it } from "vitest";
import { fixedClock } from "../../src/core/clock";
import { generateDeviceId, isValidDeviceId } from "../../src/core/device";
import { compileTriggers } from "../../src/core/ai/triggers";
import { DEFAULT_DEVICE_SETTINGS, defaultSharedSettings } from "../../src/core/model/settings";
import { MemorySecretStore, SECRET_IDS } from "../../src/core/secrets";
import {
  decodeVersioned,
  encodeVersioned,
  joinPath,
  LogWriter,
  loadSharedSettings,
  logPath,
  MemoryStorage,
  parseJsonl,
  readJson,
  readMergedLog,
  saveSharedSettings,
  SchemaVersionError,
  validateDataFolder,
  writeJson,
} from "../../src/core/storage";

describe("paths", () => {
  it("joins", () => {
    expect(joinPath("log/", "/abc", "2026-10.jsonl")).toBe("log/abc/2026-10.jsonl");
    expect(joinPath("", "")).toBe("");
  });

  it("rejects data folders Remotely Save would skip", () => {
    expect(validateDataFolder("Studied.u")).toEqual({ ok: true, path: "Studied.u" });
    expect(validateDataFolder(" /Apps/Studied.u/ ")).toEqual({ ok: true, path: "Apps/Studied.u" });
    expect(validateDataFolder(".studied").ok).toBe(false);
    expect(validateDataFolder("_data").ok).toBe(false);
    expect(validateDataFolder("Apps/_x").ok).toBe(false);
    expect(validateDataFolder("../x").ok).toBe(false);
    expect(validateDataFolder("  ").ok).toBe(false);
  });
});

describe("MemoryStorage", () => {
  it("writes, appends, lists", async () => {
    const s = new MemoryStorage();
    await s.writeText("a/b/c.json", "{}");
    await s.appendText("a/log.jsonl", "1\n");
    await s.appendText("a/log.jsonl", "2\n");
    await s.mkdir("a/empty");
    expect(await s.readText("a/log.jsonl")).toBe("1\n2\n");
    expect(await s.list("a")).toEqual({ files: ["a/log.jsonl"], folders: ["a/b", "a/empty"] });
    expect(await s.list("nope")).toEqual({ files: [], folders: [] });
    expect(await s.exists("a/b")).toBe(true);
    expect(await s.exists("a/x")).toBe(false);
    await expect(s.readText("x")).rejects.toThrow();
  });
});

describe("versioned JSON", () => {
  interface V2 {
    items: { name: string }[];
  }
  const spec = {
    version: 2,
    defaults: (): V2 => ({ items: [] }),
    migrate: (data: unknown, from: number) => (from < 2 ? { items: (data as string[]).map((name) => ({ name })) } : data),
  };

  it("round-trips with an envelope", async () => {
    const s = new MemoryStorage();
    expect(await readJson(s, "x.json", spec)).toEqual({ items: [] });
    await writeJson(s, "x.json", { items: [{ name: "a" }] }, spec);
    expect(JSON.parse(await s.readText("x.json"))).toEqual({ version: 2, data: { items: [{ name: "a" }] } });
    expect(await readJson(s, "x.json", spec)).toEqual({ items: [{ name: "a" }] });
  });

  it("migrates old versions and files without envelope", () => {
    expect(decodeVersioned(encodeVersioned(["a"], { version: 1 }), spec)).toEqual({ data: { items: [{ name: "a" }] }, migrated: true });
    expect(decodeVersioned('["b"]', spec).data).toEqual({ items: [{ name: "b" }] });
  });

  it("refuses newer versions", () => {
    expect(() => decodeVersioned('{"version":3,"data":{}}', spec, "x.json")).toThrow(SchemaVersionError);
  });
});

describe("JSONL", () => {
  it("skips broken and newer lines, migrates older ones", () => {
    const text = '{"a":1}\n\n{"a":2,"v":2}\nnot json\n[1]\n{"a":3,"v":3}\n{"a":';
    const r = parseJsonl<{ a: number }>(text, {
      version: 2,
      migrate: (l) => ({ ...l, a: (l.a as number) * 10 }),
    });
    expect(r.items.map((i) => i.a)).toEqual([10, 2]);
    expect(r.bad).toBe(3);
    expect(r.newer).toBe(1);
  });
});

describe("logs", () => {
  it("writes per device and month and merges sorted by time", async () => {
    const s = new MemoryStorage();
    const clock = fixedClock("2026-10-31T23:59:59Z");
    const laptop = new LogWriter(s, "desktop-aaaaaa", clock);
    const tablet = new LogWriter(s, "android-bbbbbb", clock);

    await laptop.append({ ev: "session_start", session: "s1", plan: { kind: "daily", day: "2026-10-31", items: [], minutes: 15 } });
    clock.advance(2000); // → November
    const ans = await laptop.append({ ev: "answer", session: "s1", task: "t1", ratings: { k3x9qa: 3 }, score: 0.85, ms: 41200, extended: false });
    await tablet.append({ ev: "skip", session: "s2", task: "t2", statIds: ["p0d1zz"], ms: 3000, t: "2026-10-31T23:59:59.500Z" });
    await tablet.append({ ev: "flag_task", task: "t2", reason: "wrong", t: "2026-11-01T00:00:01.000Z" });

    expect(ans.t).toBe("2026-11-01T00:00:01.000Z");
    expect(logPath("desktop-aaaaaa", ans.t)).toBe("log/desktop-aaaaaa/2026-11.jsonl");
    expect([...s.files.keys()].sort()).toEqual([
      "log/android-bbbbbb/2026-10.jsonl",
      "log/android-bbbbbb/2026-11.jsonl",
      "log/desktop-aaaaaa/2026-10.jsonl",
      "log/desktop-aaaaaa/2026-11.jsonl",
    ]);
    expect((await s.readText("log/desktop-aaaaaa/2026-11.jsonl")).startsWith('{"t":"2026-11-01T00:00:01.000Z","ev":"answer"')).toBe(true);

    // A half-synced line on the tablet is skipped.
    await s.appendText("log/android-bbbbbb/2026-11.jsonl", '{"t":"2026-11-0');
    const merged = await readMergedLog(s);
    expect(merged.events.map((e) => `${e.device}:${e.ev}`)).toEqual([
      "desktop-aaaaaa:session_start",
      "android-bbbbbb:skip",
      "android-bbbbbb:flag_task", // same time as the answer: device id breaks the tie
      "desktop-aaaaaa:answer",
    ]);
    expect(merged.bad).toBe(1);
    expect(merged.devices).toEqual(["android-bbbbbb", "desktop-aaaaaa"]);

    const nov = await readMergedLog(s, { fromMonth: "2026-11" });
    expect(nov.events).toHaveLength(2);
  });

  it("keeps lines in order when appends overlap", async () => {
    const s = new MemoryStorage();
    const w = new LogWriter(s, "desktop-aaaaaa", fixedClock("2026-10-25T10:00:00Z"));
    await Promise.all([1, 2, 3].map((n) => w.append({ ev: "extend", session: "s", task: `t${n}`, seconds: 30 })));
    const tasks = (await s.readText("log/desktop-aaaaaa/2026-10.jsonl")).trim().split("\n").map((l) => JSON.parse(l).task);
    expect(tasks).toEqual(["t1", "t2", "t3"]);
  });

  it("rejects invalid device ids", () => {
    expect(() => new LogWriter(new MemoryStorage(), "../x")).toThrow();
  });
});

describe("device id", () => {
  it("is generated with a platform hint", () => {
    const id = generateDeviceId("Android", () => 0.5);
    expect(id).toBe("android-iiiiii");
    expect(isValidDeviceId(id)).toBe(true);
    expect(isValidDeviceId(generateDeviceId("desktop"))).toBe(true);
    expect(isValidDeviceId("Laptop")).toBe(false);
  });
});

describe("shared settings file", () => {
  it("defaults when missing, normalizes hand edits", async () => {
    const s = new MemoryStorage();
    expect(await loadSharedSettings(s)).toEqual(defaultSharedSettings());
    await s.writeText("settings.json", JSON.stringify({ version: 1, data: { dailyMinutes: 20, dayStart: "9am", testPrepMinDays: 5, testPrepMaxDays: 3 } }));
    const loaded = await loadSharedSettings(s);
    expect(loaded.dailyMinutes).toBe(20);
    expect(loaded.dayStart).toBe("04:00");
    expect(loaded.testPrepMaxDays).toBe(5);
    expect(loaded.excludedFolders).toContain("Fächer/media");
    loaded.triggerWords = ["Suizid"];
    await saveSharedSettings(s, loaded);
    expect((await loadSharedSettings(s)).triggerWords).toEqual(["Suizid"]);
  });

  it("merges the current trigger defaults into an older saved list once and drops the retired stem", async () => {
    const s = new MemoryStorage();
    const old = ["China", "Mao", " mao ", "Suizid", "Taiwan"];
    await s.writeText("settings.json", JSON.stringify({ version: 1, data: { triggerWords: old } }));
    const loaded = await loadSharedSettings(s);
    expect(loaded.triggerWords.slice(0, 2)).toEqual(["China", "Suizid"]);
    expect(loaded.triggerWords.map((w) => w.trim())).not.toContain("Mao");
    expect(loaded.triggerWords).toContain('"Mao"');
    expect(loaded.triggerWords).toContain("Urumqi");
    expect(new Set(loaded.triggerWords).size).toBe(loaded.triggerWords.length);
    expect(compileTriggers(loaded.triggerWords).find("Die Maori in Neuseeland")).toBeNull();
    expect(compileTriggers(loaded.triggerWords).find("Mao und die Partei")).toBe('"Mao"');
    // Saved at the current version: a default the user removes stays removed.
    await saveSharedSettings(s, { ...loaded, triggerWords: loaded.triggerWords.filter((w) => w !== "Urumqi") });
    const again = await loadSharedSettings(s);
    expect(again.triggerWords).not.toContain("Urumqi");
    expect(again.triggerWords).toContain("Suizid");
  });

  it("devMode is off for a real install", () => {
    expect(DEFAULT_DEVICE_SETTINGS.devMode).toBe(false);
    expect({ ...DEFAULT_DEVICE_SETTINGS, ...{ devMode: true } }.devMode).toBe(true);
  });
});

describe("secrets", () => {
  it("memory store", () => {
    const st = new MemorySecretStore();
    expect(st.get(SECRET_IDS.deepseek)).toBeNull();
    st.set(SECRET_IDS.deepseek, "x");
    expect(st.get(SECRET_IDS.deepseek)).toBe("x");
    st.set(SECRET_IDS.deepseek, "");
    expect(st.get(SECRET_IDS.deepseek)).toBeNull();
  });
});
