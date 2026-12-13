// Replays the live chat eval (scripts/chat-eval.mjs, 30.10.2026). Matched without the system prompt (chatRequestHash). Changing a tool schema or the request
// shape invalidates tests/fixtures/ai/chat; re-recording costs real calls.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runChatEval } from "../../scripts/chat-eval-entry";
import { SENSITIVE_NOTE } from "../../scripts/lib/chat-fake-host";

const FIXTURES = join(__dirname, "../fixtures/ai");

describe("recorded chat agent", () => {
  it("picks the right tools and routes the trigger word in a tool result to Gemini", async () => {
    const { out, realCalls } = await runChatEval({ deepseekKey: "replay", geminiKey: "replay", fixturesDir: FIXTURES, mode: "replay", maxCalls: 0 });
    expect(realCalls).toBe(0);
    const by = new Map(out.map((r) => [r.scenario.name, r]));
    const event = by.get("event")!;
    expect(event.turn.toolCalls.map((c) => c.name)).toEqual(["create_event"]);
    expect(event.created[0]).toMatchObject({ title: "Chemie Test", date: "2026-11-06", type: "exam" });
    expect(by.get("standing")!.turn.toolCalls.map((c) => c.name)).toEqual(["get_standing"]);
    expect(by.get("standing")!.turn.text).toContain("RAID");
    expect(by.get("focus")!.focus[0]).toMatchObject({ label: "RAID" });
    const note = by.get("note")!;
    expect(note.turn.provider).toBe("gemini");
    expect(note.turn.triggered).toBe(true);
    expect(note.turn.sources.map((s) => s.path)).toEqual([SENSITIVE_NOTE]);
    expect(note.turn.usages.map((u) => u.provider)).toEqual(["deepseek", "gemini", "gemini"]);
  });

  it("recordings hold no key", () => {
    for (const f of readdirSync(join(FIXTURES, "chat"))) {
      const text = readFileSync(join(FIXTURES, "chat", f), "utf8");
      expect(text).not.toMatch(/Bearer |x-goog-api-key|sk-[a-z0-9]{10}|AIza/);
    }
  });
});
