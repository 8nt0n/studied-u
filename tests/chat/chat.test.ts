// The agent on real providers with a mocked transport: tool loop, reasoning + signature round trip, trigger words in
// tool results, decline/marker fallback, delete only by confirmation, chat file, error states.
import { describe, expect, it } from "vitest";
import { MAX_TOOL_ROUNDS, runTurn } from "../../src/core/chat/agent";
import { ChatStore, MAX_CHATS, historyMessages, newConversation, type Conversation } from "../../src/core/chat/model";
import { noteExcerpt, resolveNotePath, searchNotes, standingSummary, statsForTopic } from "../../src/core/chat/search";
import { ChatSession } from "../../src/core/chat/service";
import { linkedPaths, parseChatText } from "../../src/core/chat/text";
import { createChatTools } from "../../src/core/chat/tools";
import { chatDateBlock, chatSystem, dayLabel } from "../../src/core/prompts/chat";
import { compileTriggers } from "../../src/core/ai/triggers";
import { DEFAULT_TRIGGER_WORDS } from "../../src/core/model/settings";
import { MemoryStorage } from "../../src/core/storage/memory";
import { fakeChatHost, fakeSubjects, SENSITIVE_NOTE } from "../../scripts/lib/chat-fake-host";
import { dsText, gmText, json, setup } from "../ai/helpers";

const dsCalls = (calls: { name: string; args: unknown }[], reasoning = "thinking…") =>
  json(200, {
    model: "deepseek-flash",
    choices: [{ finish_reason: "tool_calls", message: { content: "", reasoning_content: reasoning, tool_calls: calls.map((c, i) => ({ id: `c${i}`, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args) } })) } }],
    usage: { prompt_tokens: 100, completion_tokens: 10 },
  });
const gmCall = (name: string, args: unknown, signature = "sig-1") => gmText("", { parts: [{ functionCall: { name, args }, thoughtSignature: signature }] });

const NOTES = { "Fächer/Inf/RAID.md": "---\ntags: [x]\n---\n# RAID\n\nRAID 5 nutzt Parität. ^su-abc123\n<!--SR:!2026-01-01,1,250-->\n", [SENSITIVE_NOTE]: "# Ostasien\n\nDie Regierung zog nach Taiwan.\n" };

function turn(script: Parameters<typeof setup>[0], user = "Hallo", o: Parameters<typeof setup>[1] = {}, h: { sensitive?: boolean } = {}) {
  const s = setup(script, o);
  const f = fakeChatHost({ notes: NOTES });
  const run = runTurn({ router: s.router, tools: createChatTools(f.host), system: "sys", history: [], user, ...h });
  return { ...s, ...f, aiLog: s.events, run };
}

describe("agent loop", () => {
  it("runs a tool and passes DeepSeek's reasoning_content back on the next request", async () => {
    const t = turn({ deepseek: [dsCalls([{ name: "create_event", args: { title: "Chemie Test", date: "2026-11-06", type: "exam", subject: "Chemie" } }], "denke nach"), dsText("Eingetragen.")] });
    const r = await t.run;
    expect(r.error).toBeUndefined();
    expect(r.text).toBe("Eingetragen.");
    expect(r.cards).toEqual([{ kind: "event", verb: "created", eventId: "2026-11-06 Chemie Test", title: "Chemie Test", label: "Fri 06.11.", day: "2026-11-06" }]);
    expect(t.events.map((e) => e.id)).toContain("2026-11-06 Chemie Test");
    const second = t.requests[1]!.json;
    expect(second.thinking).toEqual({ type: "enabled" });
    const assistant = second.messages.find((m: { role: string }) => m.role === "assistant");
    expect(assistant.reasoning_content).toBe("denke nach");
    expect(assistant.tool_calls[0].function.name).toBe("create_event");
    expect(second.messages.at(-1)).toMatchObject({ role: "tool", tool_call_id: "c0" });
    expect(second.tools.map((x: { function: { name: string } }) => x.function.name)).toContain("decline");
  });

  it("logs ai_usage for every round", async () => {
    const t = turn({ deepseek: [dsCalls([{ name: "get_overview", args: {} }]), dsText("Ok")] });
    await t.run;
    expect(t.aiLog.filter((e) => e.ev === "ai_usage")).toHaveLength(2);
  });

  it("sends Gemini's thought signature back with its call", async () => {
    const t = turn({ gemini: [gmCall("get_overview", {}), gmText("Alles gut.")] }, "Wie läuft's?", { dsKey: null });
    const r = await t.run;
    expect(r.text).toBe("Alles gut.");
    const model = t.requests[1]!.json.contents.find((c: { role: string }) => c.role === "model");
    expect(model.parts[0]).toMatchObject({ functionCall: { name: "get_overview" }, thoughtSignature: "sig-1" });
    expect(t.requests[1]!.json.contents.at(-1).parts[0].functionResponse.name).toBe("get_overview");
  });

  it("gives up tools after the round limit and asks for an answer", async () => {
    const calls = Array.from({ length: MAX_TOOL_ROUNDS }, (_, i) => dsCalls([{ name: "search_notes", args: { query: `raid ${i}` } }]));
    const t = turn({ deepseek: [...calls, dsText("Das reicht.")] });
    const r = await t.run;
    expect(r.rounds).toBe(MAX_TOOL_ROUNDS);
    expect(r.text).toBe("Das reicht.");
    expect(t.requests).toHaveLength(MAX_TOOL_ROUNDS + 1);
    expect(t.requests.at(-1)!.json.tools.map((x: { function: { name: string } }) => x.function.name)).toEqual(["decline"]);
  });

  it("does not repeat an identical write in one turn; bad arguments and unknown tools go back as errors", async () => {
    const a = { title: "Chemie Test", date: "2026-11-06", type: "exam", subject: "Chemie" };
    const t = turn({ deepseek: [dsCalls([{ name: "create_event", args: a }]), dsCalls([{ name: "create_event", args: a }, { name: "create_event", args: { title: 3 } }, { name: "nope", args: {} }]), dsText("Fertig.")] });
    const r = await t.run;
    expect(t.events.filter((e) => e.title === "Chemie Test")).toHaveLength(1);
    expect(r.cards).toHaveLength(1);
    expect(JSON.stringify(r.toolCalls[2]!.result)).toMatch(/Bad arguments/);
    expect(JSON.stringify(r.toolCalls[3]!.result)).toMatch(/Unknown tool/);
  });

  it("stopped: no further request", async () => {
    const s = setup({ deepseek: [] });
    const f = fakeChatHost();
    const r = await runTurn({ router: s.router, tools: createChatTools(f.host), system: "s", history: [], user: "x", stopped: () => true });
    expect(r.error?.kind).toBe("stopped");
    expect(s.requests).toHaveLength(0);
  });
});

describe("trigger words", () => {
  it("a read_note result with a trigger word moves the rest of the turn to Gemini", async () => {
    const t = turn({ deepseek: [dsCalls([{ name: "read_note", args: { path: SENSITIVE_NOTE } }])], gemini: [gmText("Laut Notiz …")] }, "Lies die Notiz zu Ostasien");
    const r = await t.run;
    expect(r.provider).toBe("gemini");
    expect(r.triggered).toBe(true);
    expect(t.requests.map((q) => (q.url.includes("deepseek") ? "ds" : "gm"))).toEqual(["ds", "gm"]);
    expect(t.aiLog.some((e) => e.ev === "ai_fallback" && e.reason === "trigger_word")).toBe(true);
    // DeepSeek's call in Gemini's history carries the placeholder signature, the result follows as functionResponse.
    const model = t.requests[1]!.json.contents.find((c: { role: string }) => c.role === "model");
    expect(model.parts[0].thoughtSignature).toBeTruthy();
  });

  it("a trigger word in the user's message goes to Gemini at once; without a Gemini key it says so", async () => {
    const a = await turn({ gemini: [gmText("Antwort")] }, "Was ist mit Taiwan?").run;
    expect(a.provider).toBe("gemini");
    const b = turn({}, "Was ist mit Taiwan?", { gmKey: null });
    expect((await b.run).error?.kind).toBe("needs-gemini");
    expect(b.requests).toHaveLength(0);
  });

  it("a trigger word in the model's own tool arguments moves the turn too", async () => {
    const t = turn({ deepseek: [dsCalls([{ name: "search_notes", args: { query: "Taiwan" } }])], gemini: [gmText("Nichts gefunden.")] }, "Was sagen meine Notizen zur Insel?");
    expect((await t.run).provider).toBe("gemini");
  });

  it("a sensitive conversation stays on Gemini without a new trigger word", async () => {
    const r = await turn({ gemini: [gmText("Weiter")] }, "und dann?", {}, { sensitive: true }).run;
    expect(r.provider).toBe("gemini");
  });

  it("the system prompt holds no trigger word", () => {
    expect(compileTriggers(DEFAULT_TRIGGER_WORDS).find(chatSystem("2026-10-30", "2026-10-30"))).toBeNull();
  });
});

describe("refusals (plan §9.4)", () => {
  it("the decline tool falls back to Gemini, which sees the round so far; the turn then stays there", async () => {
    const t = turn({
      deepseek: [dsCalls([{ name: "get_overview", args: {} }]), dsCalls([{ name: "decline", args: { reason: "kann nicht" } }])],
      gemini: [gmCall("get_overview", {}), gmText("Hier die Antwort.")],
    });
    const r = await t.run;
    expect(r.text).toBe("Hier die Antwort.");
    expect(t.requests.map((q) => (q.url.includes("deepseek") ? "ds" : "gm"))).toEqual(["ds", "ds", "gm", "gm"]);
    expect(t.aiLog.some((e) => e.ev === "ai_fallback" && e.reason === "refusal")).toBe(true);
  });

  it("the [[CANNOT_ANSWER]] marker counts as a refusal; if Gemini refuses too the user sees it", async () => {
    const t = turn({ deepseek: [dsText("[[CANNOT_ANSWER]]\nGeht nicht")], gemini: [gmText("[[CANNOT_ANSWER]]\nauch nicht")] });
    const r = await t.run;
    expect(r.error?.kind).toBe("declined");
    expect(r.error?.message).toContain("auch nicht");
  });
});

describe("error states", () => {
  const kind = async (s: Parameters<typeof setup>[0], o: Parameters<typeof setup>[1] = {}) => (await turn(s, "Hallo", o).run).error?.kind;
  it("no key", async () => expect(await kind({}, { dsKey: null, gmKey: null })).toBe("no-key"));
  it("offline", async () => expect(await kind({ deepseek: ["network"], gemini: ["network"] })).toBe("offline"));
  it("timeout", async () => expect(await kind({ deepseek: ["timeout"], gemini: ["timeout"] })).toBe("offline"));
  it("quota", async () => expect(await kind({ deepseek: [json(402, { error: { message: "Insufficient Balance" } })], gemini: [json(429, { error: { status: "RESOURCE_EXHAUSTED", message: "quota" } })] })).toBe("quota"));
  it("server error", async () => expect(await kind({ deepseek: [json(500, {})] }, { gmKey: null })).toBe("busy"));
  it("keeps the cards of tools that already ran", async () => {
    const t = turn({ deepseek: [dsCalls([{ name: "create_event", args: { title: "Fest", date: "2026-11-06", type: "event" } }]), "network"] }, "x", { gmKey: null });
    const r = await t.run;
    expect(r.error?.kind).toBe("offline");
    expect(r.cards).toHaveLength(1);
  });
});

describe("tools", () => {
  const tools = (o = {}) => {
    const f = fakeChatHost({ notes: NOTES, ...o });
    const by = new Map(createChatTools(f.host).map((t) => [t.spec.name, t]));
    return { ...f, run: (n: string, a: Record<string, unknown> = {}) => by.get(n)!.run(a), by };
  };

  it("has the tools of plan §9.6 with object schemas", () => {
    const names = [...tools().by.keys()].sort();
    expect(names).toEqual(["create_event", "create_focus", "delete_event", "get_overview", "get_standing", "list_events", "open_event", "open_view", "read_note", "replan_testprep", "search_notes", "update_event"]);
    for (const t of tools().by.values()) expect(t.spec.parameters).toMatchObject({ type: "object", additionalProperties: false });
  });

  it("delete_event only asks: the event stays until the card is confirmed", async () => {
    const t = tools();
    const r = await t.run("delete_event", { id: "2026-11-02 Informatik Systeme Test" });
    expect(r.card).toMatchObject({ kind: "delete", state: "pending" });
    expect(JSON.stringify(r.result)).toContain("awaiting_user_confirmation");
    expect(t.events).toHaveLength(1);
  });

  it("create_event refuses past or broken dates, finds the subject, reports duplicates", async () => {
    const t = tools();
    expect(JSON.stringify((await t.run("create_event", { title: "A", date: "2026-10-01", type: "event" })).result)).toMatch(/past/);
    expect(JSON.stringify((await t.run("create_event", { title: "A", date: "Freitag", type: "event" })).result)).toMatch(/YYYY-MM-DD/);
    await t.run("create_event", { title: "Informatik Klausur", date: "2026-11-20", type: "exam", subject: "Informatik" });
    expect(t.events.at(-1)!.subject).toBe("informatik-systeme-lk");
    expect(JSON.stringify((await t.run("create_event", { title: "Informatik Klausur", date: "2026-11-20", type: "exam", subject: "Informatik" })).result)).toMatch(/already exists/);
  });

  it("update_event moves an event; open_event + open_view navigate", async () => {
    const t = tools();
    const r = await t.run("update_event", { id: "2026-11-02 Informatik Systeme Test", date: "2026-11-09" });
    expect(r.card).toMatchObject({ verb: "updated", eventId: "2026-11-09 Informatik Systeme Test", label: "Mon 09.11." });
    expect((await t.run("open_event", { id: "2026-11-09 Informatik Systeme Test" })).navigate).toEqual({ route: "calendar", params: { event: "2026-11-09 Informatik Systeme Test", day: "2026-11-09" } });
    expect((await t.run("open_view", { name: "stats" })).navigate).toEqual({ route: "stats" });
  });

  it("create_focus takes a topic, weakest stats first, minutes limit them", async () => {
    const t = tools();
    const r = await t.run("create_focus", { topic: "RAID", minutes: 2 });
    expect(t.focus[0]).toMatchObject({ statIds: ["s1"], label: "RAID", when: "2026-10-30", repeatDays: 1 });
    expect(r.card).toMatchObject({ kind: "focus", runId: "focus-1--2026-10-30" });
    expect(JSON.stringify((await t.run("create_focus", { topic: "Quantenphysik" })).result)).toMatch(/No stats/);
  });

  it("replan_testprep reports the plan; not for plain events", async () => {
    const t = tools();
    expect((await t.run("replan_testprep", { exam: "2026-11-02 Informatik Systeme Test" })).card).toMatchObject({ kind: "testprep" });
    await t.run("create_event", { title: "Fest", date: "2026-11-06", type: "event" });
    expect(JSON.stringify((await t.run("replan_testprep", { exam: "2026-11-06 Fest" })).result)).toMatch(/not an exam/);
  });

  it("read_note only reads scanned notes and reports the source", async () => {
    const t = tools();
    const r = await t.run("read_note", { path: "Fächer/Inf/RAID" });
    expect(r.sources).toEqual([{ path: "Fächer/Inf/RAID.md", title: "RAID" }]);
    expect(JSON.stringify(r.result)).not.toMatch(/su-abc123|SR:|tags/);
    expect(JSON.stringify((await t.run("read_note", { path: ".obsidian/data.json" })).result)).toMatch(/No study note/);
  });
});

describe("pure helpers", () => {
  it("searchNotes ranks hits and folds umlauts", () => {
    const docs = [
      { path: "a/Prozessverständnis.md", blocks: [{ text: "Wertschöpfung ist der Sinn", headingPath: ["Grundlagen"] }] },
      { path: "b/RAID.md", blocks: [{ text: "RAID 5 nutzt Paritaet", headingPath: [] }] },
    ];
    expect(searchNotes("Wertschöpfung", docs)[0]!.path).toBe("a/Prozessverständnis.md");
    expect(searchNotes("was ist raid", docs).map((h) => h.path)).toEqual(["b/RAID.md"]);
    expect(searchNotes("", docs)).toEqual([]);
  });
  it("resolveNotePath: exact, without .md, unique file name, nothing else", () => {
    expect(resolveNotePath("x/A", ["x/A.md"])).toBe("x/A.md");
    expect(resolveNotePath("y/A.md", ["x/A.md"])).toBe("x/A.md");
    expect(resolveNotePath("A.md", ["x/A.md", "y/A.md"])).toBeNull();
  });
  it("noteExcerpt cuts to a section and caps", () => {
    const t = "# A\n\neins\n\n## B\n\nzwei\n\n# C\n\ndrei";
    expect(noteExcerpt(t, "B").text).toContain("zwei");
    expect(noteExcerpt(t, "B").text).not.toContain("drei");
    expect(noteExcerpt("x".repeat(100), null, 10)).toMatchObject({ truncated: true });
    expect(noteExcerpt(t, "Z").headingFound).toBe(false);
  });
  it("standingSummary stays small and names the weakest stats", () => {
    expect(standingSummary(fakeSubjects())).toMatchObject({ subjects: [{ name: "Informatik Systeme LK" }, { name: "Biologie" }] });
    const inf = standingSummary(fakeSubjects(), "Informatik") as { topics: { name: string }[]; weakest_stats: { id: string }[] };
    expect(inf.topics.map((t) => t.name)).toEqual(["RAID", "Vorgehensmodelle"]);
    expect(inf.weakest_stats[0]!.id).toBe("s1");
    expect(standingSummary(fakeSubjects(), "Latein")).toMatchObject({ error: expect.stringContaining("Latein") });
    expect(statsForTopic("Wasserfallmodell", fakeSubjects()).map((s) => s.id)).toEqual(["s3"]);
  });
  it("parseChatText: lines, bullets, links with and without a label", () => {
    const l = parseChatText("# Titel\nSiehe [[a/b.md|Notiz]] und **fett**\n- [[c/d.md]]\n\n[x](e/f%20g.md)");
    expect(l.map((x) => x.type)).toEqual(["h", "p", "li", "p"]);
    expect(l[1]!.spans[1]).toEqual({ t: "link", path: "a/b.md", text: "Notiz" });
    expect(l[2]!.spans[0]).toEqual({ t: "link", path: "c/d.md", text: "d" });
    expect(linkedPaths("[[a/b.md#H|x]] [[a/b.md]]")).toEqual(["a/b.md"]);
  });
  it("the date block has weekday + date; dayLabel", () => {
    expect(chatDateBlock("2026-10-30", "2026-10-30")).toContain("Today is Friday, 2026-10-30");
    expect(chatDateBlock("2026-10-30", "2026-10-30")).toContain("Friday 2026-11-06");
    expect(dayLabel("2026-11-06")).toBe("Fri 06.11.");
  });
});

describe("conversation, chat file, session", () => {
  const chatOf = (i: number): Conversation => ({ ...newConversation(`Chat ${i}`, new Date(Date.UTC(2026, 9, 1, 0, i))), id: `c${i}` });

  it("history carries reasoning and a memo of what was done, no tool rounds", () => {
    const c = newConversation("x", new Date());
    c.entries.push({ role: "user", text: "Trag ein", at: "t" });
    c.entries.push({ role: "assistant", text: "Ok", at: "t", reasoning: "r", sources: [], cards: [{ kind: "event", verb: "created", eventId: "e1", title: "T", label: "Fri 06.11.", day: "2026-11-06" }] });
    const h = historyMessages(c);
    expect(h[1]).toMatchObject({ role: "assistant", reasoning: "r" });
    expect(h[1]!.content).toContain('created event id="e1"');
  });

  it("an assistant turn without reasoning is sent with an empty one when tools and thinking are on (after a Gemini turn)", async () => {
    const s = setup({ deepseek: [dsText("Ok")] });
    const f = fakeChatHost();
    await runTurn({ router: s.router, tools: createChatTools(f.host), system: "s", history: [{ role: "user", content: "a" }, { role: "assistant", content: "b" }], user: "c" });
    expect(s.requests[0]!.json.messages[2]).toEqual({ role: "assistant", content: "b", reasoning_content: "" });
  });

  it("the chat file keeps the last 20 per device and survives a reload", async () => {
    const storage = new MemoryStorage();
    const store = new ChatStore(storage, "dev1");
    const chats = Array.from({ length: MAX_CHATS + 3 }, (_, i) => chatOf(i));
    await store.save({ activeId: "c0", chats });
    const back = await new ChatStore(storage, "dev1").load();
    expect(back.chats).toHaveLength(MAX_CHATS);
    expect(back.chats[0]!.id).toBe(`c${MAX_CHATS + 2}`);
    expect(back.activeId).toBeNull(); // c0 fell out
    expect((await new ChatStore(storage, "dev2").load()).chats).toEqual([]);
  });

  const session = (script: Parameters<typeof setup>[0]) => {
    const s = setup(script);
    const f = fakeChatHost({ notes: NOTES });
    const deleted: string[] = [];
    const store = new ChatStore(new MemoryStorage(), "d");
    const session = new ChatSession({ router: s.router, host: f.host, tools: createChatTools(f.host), store, deleteEvent: async (id) => void deleted.push(id) });
    return { ...s, ...f, session, deleted, store };
  };

  it("deletes only on the card's confirmation; a second tap does nothing; Keep keeps", async () => {
    const t = session({ deepseek: [dsCalls([{ name: "delete_event", args: { id: "2026-11-02 Informatik Systeme Test" } }]), dsText("Bitte bestätige unten."), dsCalls([{ name: "delete_event", args: { id: "2026-11-02 Informatik Systeme Test" } }]), dsText("Bitte bestätige.")] });
    await t.session.send("Lösch den Test");
    expect(t.deleted).toEqual([]);
    await t.session.confirmDelete(1, 0);
    await t.session.confirmDelete(1, 0);
    expect(t.deleted).toEqual(["2026-11-02 Informatik Systeme Test"]);
    const c = (await t.session.current())!;
    expect(c.entries[1]).toMatchObject({ cards: [{ state: "deleted" }] });
    await t.session.send("nochmal");
    await t.session.keepEvent(3, 0);
    expect(t.deleted).toHaveLength(1);
    expect(((await t.session.current())!.entries[3] as { cards: { state: string }[] }).cards[0]!.state).toBe("kept");
  });

  it("marks the conversation sensitive after a trigger word, New chat ends it, the next message starts fresh", async () => {
    const t = session({ gemini: [gmText("Antwort"), gmText("Weiter")], deepseek: [dsText("Neu")] });
    await t.session.send("Was ist mit Taiwan?");
    expect((await t.session.current())!.sensitive).toBe(true);
    await t.session.send("und dann?");
    await t.session.newChat();
    expect(await t.session.current()).toBeNull();
    const r = (await t.session.send("Hallo"))!;
    expect(r.chat.sensitive).toBeUndefined();
    expect(r.turn.provider).toBe("deepseek");
    expect((await t.store.load()).chats).toHaveLength(2);
  });
});
