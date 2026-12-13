// Phase 5 review: every test here failed before its fix.
import { stripMemo } from "../../src/core/chat/model";
import { mergeDescription } from "../../src/core/chat/tools";
import { describe, expect, it } from "vitest";
import { classifyFailure, runTurn } from "../../src/core/chat/agent";
import { ChatStore, HISTORY_ENTRIES, MAX_REASONING_CHARS, type Conversation } from "../../src/core/chat/model";
import { ChatSession } from "../../src/core/chat/service";
import { parseChatText } from "../../src/core/chat/text";
import { createChatTools } from "../../src/core/chat/tools";
import { MemoryStorage } from "../../src/core/storage/memory";
import { fakeChatHost, SENSITIVE_NOTE } from "../../scripts/lib/chat-fake-host";
import { dsText, gmText, json, setup } from "../ai/helpers";

const dsCalls = (calls: { name: string; args: unknown }[]) =>
  json(200, {
    model: "deepseek-flash",
    choices: [{ finish_reason: "tool_calls", message: { content: "", reasoning_content: "r", tool_calls: calls.map((c, i) => ({ id: `c${i}`, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args) } })) } }],
    usage: { prompt_tokens: 100, completion_tokens: 10 },
  });
const NOTES = { [SENSITIVE_NOTE]: "# Ostasien\n\nDie Regierung zog nach Taiwan.\n" };
const EVENT = "2026-11-02 Informatik Systeme Test";

function session(script: Parameters<typeof setup>[0], o: Parameters<typeof setup>[1] = {}, storage = new MemoryStorage()) {
  const s = setup(script, o);
  const f = fakeChatHost({ notes: NOTES });
  const store = new ChatStore(storage, "d");
  const make = () => new ChatSession({ router: s.router, host: f.host, tools: createChatTools(f.host), store, deleteEvent: async () => {} });
  return { ...s, ...f, store, storage, make, session: make() };
}

describe("ChatSession", () => {
  it("refuses a second send while a turn runs (double tap, remounted Home)", async () => {
    const t = session({ deepseek: [dsText("Eins.")] });
    const [a, b] = await Promise.all([t.session.send("Hallo"), t.session.send("Hallo")]);
    expect(a).not.toBeNull();
    expect(b).toBeNull();
    expect(t.requests).toHaveLength(1);
    expect((await t.session.current())!.entries.map((e) => e.role)).toEqual(["user", "assistant"]);
  });

  it("New chat frees the send, and the dropped turn reports itself as stale", async () => {
    let release: (v: void) => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const t = session({ deepseek: [() => dsText("Alt."), dsText("Neu.")] });
    const router = t.router;
    const chat = router.chat.bind(router);
    let n = 0;
    router.chat = (async (...a: Parameters<typeof chat>) => {
      if (n++ === 0) await gate;
      return chat(...a);
    }) as typeof router.chat;
    const old = t.session.send("Erste");
    await new Promise((r) => setTimeout(r, 0));
    await t.session.newChat();
    t.host.now = () => new Date("2026-10-30T15:00:00Z");
    const next = await t.session.send("Zweite");
    expect(next?.chat.entries.at(-1)).toMatchObject({ text: "Alt." });
    release();
    const dropped = await old;
    expect(dropped?.stale).toBe(true);
    expect((await t.session.current())!.title).toBe("Zweite");
  });

  it("keeps the Gemini route when the app dies in the turn that found the trigger word in a note", async () => {
    const t = session({ deepseek: [dsCalls([{ name: "read_note", args: { path: SENSITIVE_NOTE } }])] });
    // Round 2 is on its way to Gemini and never comes back (Obsidian is closed).
    const chat = t.router.chat.bind(t.router);
    let n = 0;
    t.router.chat = (async (...a: Parameters<typeof chat>) => {
      if (n++ === 0) return chat(...a);
      return new Promise(() => {});
    }) as typeof t.router.chat;
    void t.session.send("Was steht zu Ostasien da?");
    await new Promise((r) => setTimeout(r, 20));
    const after = await t.make().current();
    expect(after?.sensitive).toBe(true);
  });

  it("closes a turn the app did not finish, so the chat offers Try again", async () => {
    const t = session({});
    await t.store.save({ activeId: "c", chats: [{ id: "c", title: "x", created: "a", updated: "a", entries: [{ role: "user", text: "Hallo", at: "a" }] }] });
    const c = (await t.make().current())!;
    expect(c.entries.at(-1)).toMatchObject({ role: "assistant", error: { kind: "failed" } });
  });

  it("stores a failure as an answer when the turn throws before the first request", async () => {
    const t = session({ deepseek: [dsText("Ok.")] });
    t.host.today = async () => {
      throw new Error("no settings");
    };
    const r = await t.session.send("Hallo");
    expect(r?.chat.entries.at(-1)).toMatchObject({ role: "assistant", error: { kind: "failed" } });
    t.host.today = async () => "2026-10-30";
    expect(await t.session.send("Nochmal")).not.toBeNull();
  });

  it("points older cards at the event's new id after a rename", async () => {
    const t = session({
      deepseek: [
        dsCalls([{ name: "create_event", args: { title: "Chemie Test", date: "2026-11-06", type: "exam", subject: "Chemie" } }]),
        dsText("Ja."),
        dsCalls([{ name: "update_event", args: { id: "2026-11-06 Chemie Test", date: "2026-11-09" } }]),
        dsText("Verschoben."),
      ],
    });
    await t.session.send("Trag ein");
    await t.session.send("Verschieb");
    const c = (await t.session.current())!;
    expect(c.entries[1]).toMatchObject({ cards: [{ eventId: "2026-11-09 Chemie Test", day: "2026-11-09", label: "Mon 09.11." }] });
  });

  it("two delete_event calls in one turn give one card", async () => {
    const t = session({ deepseek: [dsCalls([{ name: "delete_event", args: { id: EVENT } }, { name: "delete_event", args: { id: EVENT } }]), dsText("Bestätige unten.")] });
    const r = await t.session.send("Lösch ihn");
    expect(r?.turn.cards).toHaveLength(1);
  });
});

describe("chat file", () => {
  it("drops reasoning outside the history window and caps the rest", async () => {
    const storage = new MemoryStorage();
    const store = new ChatStore(storage, "d");
    const entries: Conversation["entries"] = [];
    for (let i = 0; i < 40; i++) entries.push(i % 2 ? { role: "assistant", text: "a", at: "t", cards: [], sources: [], reasoning: "x".repeat(10_000) } : { role: "user", text: "u", at: "t" });
    await store.save({ activeId: "c", chats: [{ id: "c", title: "x", created: "a", updated: "a", entries }] });
    const saved = (await store.load()).chats[0]!.entries;
    const kept = saved.flatMap((e, i) => (e.role === "assistant" && e.reasoning ? [i] : []));
    expect(kept.length).toBe(HISTORY_ENTRIES / 2);
    expect(Math.min(...kept)).toBeGreaterThanOrEqual(40 - HISTORY_ENTRIES);
    expect(saved.every((e) => e.role !== "assistant" || (e.reasoning?.length ?? 0) <= MAX_REASONING_CHARS)).toBe(true);
    expect(entries[39]).toMatchObject({ reasoning: "x".repeat(10_000) });
  });
});

describe("agent", () => {
  const turn = (script: Parameters<typeof setup>[0], o: Parameters<typeof setup>[1] = {}, more: Partial<Parameters<typeof runTurn>[0]> = {}) => {
    const s = setup(script, o);
    const f = fakeChatHost({ notes: NOTES });
    const before = f.events.length;
    return { ...s, ...f, toolCallsRun: () => f.events.length - before, run: runTurn({ router: s.router, tools: createChatTools(f.host), system: "sys", history: [], user: "Hallo", ...more }) };
  };

  it("sends a DeepSeek answer that brings up a trigger word again to Gemini", async () => {
    const t = turn({ deepseek: [dsText("Das betrifft Taiwan und seinen Status.")], gemini: [gmText("Antwort von Gemini.")] });
    const r = await t.run;
    expect(r).toMatchObject({ text: "Antwort von Gemini.", provider: "gemini", triggered: true });
    expect(r.unchecked).toBeUndefined();
  });

  it("keeps DeepSeek's answer, flagged, when Gemini cannot take it", async () => {
    const t = turn({ deepseek: [dsText("Das betrifft Taiwan.")] }, { gmKey: null });
    const r = await t.run;
    expect(r).toMatchObject({ text: "Das betrifft Taiwan.", provider: "deepseek", triggered: true, unchecked: true });
    expect(r.error).toBeUndefined();
  });

  it("does not call Gemini for a clean answer", async () => {
    const t = turn({ deepseek: [dsText("Alles gut.")] });
    await t.run;
    expect(t.requests).toHaveLength(1);
  });

  it("takes null for an optional argument (a model writes that instead of leaving it out)", async () => {
    const t = turn({ deepseek: [dsCalls([{ name: "get_standing", args: { subject: null, topic: null } }]), dsText("Ok.")] });
    const r = await t.run;
    expect(JSON.stringify(r.toolCalls[0]!.result)).not.toContain("Bad arguments");
  });

  it("rejects list_events dates that are not dates", async () => {
    const t = turn({ deepseek: [dsCalls([{ name: "list_events", args: { from: "gestern" } }]), dsText("Ok.")] });
    const r = await t.run;
    expect(r.toolCalls[0]!.result).toMatchObject({ error: expect.stringContaining("gestern") });
  });

  it("does not run a tool with an out-of-range or wrong-type argument", async () => {
    const t = turn({ deepseek: [dsCalls([{ name: "create_focus", args: { topic: "RAID", minutes: 99 } }, { name: "create_event", args: { title: 5, date: "2026-11-06", type: "exam" } }]), dsText("Ok.")] });
    const r = await t.run;
    expect(r.toolCalls.map((c) => JSON.stringify(c.result))).toEqual([expect.stringContaining("Bad arguments"), expect.stringContaining("Bad arguments")]);
    expect(t.focus).toEqual([]);
  });

  it("ends a turn whose tool hangs", async () => {
    const f = fakeChatHost({ notes: NOTES });
    const s = setup({ deepseek: [dsCalls([{ name: "get_overview", args: {} }]), dsText("Ok.")] });
    f.host.overview = () => new Promise(() => {});
    const r = await runTurn({ router: s.router, tools: createChatTools(f.host), system: "s", history: [], user: "x", toolTimeoutMs: 5 });
    expect(r.toolCalls[0]!.result).toMatchObject({ error: expect.stringContaining("too long") });
    expect(r.text).toBe("Ok.");
  });

  it("runs no tool of an answer that arrives after New chat", async () => {
    let stopped = false;
    const t = turn({ deepseek: [() => ((stopped = true), dsCalls([{ name: "create_event", args: { title: "Fest", date: "2026-11-06", type: "event" } }]))] }, {}, { stopped: () => stopped });
    const r = await t.run;
    expect(r.error?.kind).toBe("stopped");
    expect(t.toolCallsRun()).toBe(0);
  });

  it("stops between rounds past the turn deadline", async () => {
    let now = 0;
    const t = turn({ deepseek: [() => ((now += 10_000), dsCalls([{ name: "get_overview", args: {} }])), dsText("Nie.")] }, {}, { turnDeadlineMs: 5_000, nowMs: () => now });
    const r = await t.run;
    expect(r.error).toMatchObject({ kind: "failed", message: expect.stringContaining("too long") });
    expect(t.requests).toHaveLength(1);
  });

  it("says the AI is busy on a 503 instead of printing the raw error", () => {
    const e = classifyFailure({ ok: false, reason: "http", detail: "gemini-3.5-flash: http 503 UNAVAILABLE: high demand", attempts: [{ provider: "gemini", outcome: "http", detail: "http 503" }], provider: null, usages: [], costUsd: 0 } as never);
    expect(e.kind).toBe("busy");
    expect(e.message).not.toMatch(/503/);
  });
});

describe("chat text", () => {
  const math = (t: string) => parseChatText(t).flatMap((l) => l.spans.filter((s) => s.t === "math"));

  it("finds $…$, $$…$$, \\(…\\) and \\[…\\], also a $$ block over several lines", () => {
    expect(math("Es gilt $a^2+b^2=c^2$ immer.")).toEqual([{ t: "math", tex: "a^2+b^2=c^2", display: false }]);
    expect(math("$$x = 1$$")).toEqual([{ t: "math", tex: "x = 1", display: true }]);
    expect(math("Also \\(x_1\\) und \\[y^2\\]")).toEqual([{ t: "math", tex: "x_1", display: false }, { t: "math", tex: "y^2", display: true }]);
    expect(math("$$\nx = 1\n+ 2\n$$")).toEqual([{ t: "math", tex: "x = 1 + 2", display: true }]);
  });

  it("leaves prices and code alone", () => {
    expect(math("Das kostet 5$ und 10$.")).toEqual([]);
    expect(math("`$x$` bleibt Code")).toEqual([]);
  });
});

describe("update_event description", () => {
  it("adds to the old text, never drops it", () => {
    expect(mergeDescription("Vorgehensmodelle", "Hilfsmittel Taschenrechner")).toBe("Vorgehensmodelle\n\nHilfsmittel Taschenrechner");
  });
  it("takes a full rewrite that contains the old text, and ignores a repeat", () => {
    expect(mergeDescription("Thema A", "Thema A und B")).toBe("Thema A und B");
    expect(mergeDescription("Thema A und B", "Thema A")).toBe("Thema A und B");
  });
  it("an empty description just takes the new text", () => {
    expect(mergeDescription(undefined, " Neu ")).toBe("Neu");
  });
});

describe("stripMemo", () => {
  it("removes a memo the model imitated", () => {
    expect(stripMemo('Steht am 5.11.\n\n[Done in this turn: updated event id="2026-11-05 Klausur" (Thu 05.11.)]')).toBe("Steht am 5.11.");
  });
  it("leaves normal text alone", () => {
    expect(stripMemo("Das [wichtige] Thema")).toBe("Das [wichtige] Thema");
  });
});
