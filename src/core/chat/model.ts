/** Chat conversations (plan §8.1, §9.6): what is shown, what goes back to the model, the per-device chat file. */

import type { Message, ProviderId } from "../ai/types";
import type { StorageAdapter } from "../storage/adapter";
import { readJson, writeJson, type JsonSpec } from "../storage/json";

export const MAX_CHATS = 20;
/** Entries of earlier turns sent back to the model (6 exchanges keep the context and the bill small). */
export const HISTORY_ENTRIES = 12;
/** Reasoning kept per answer. DeepSeek takes shortened or empty reasoning back, it only has to be there. */
export const MAX_REASONING_CHARS = 4000;

/** Action cards under an answer. Everything a tool changed shows up here, so nothing happens unseen. */
export type ChatCard =
  | { kind: "event"; verb: "created" | "updated" | "opened"; eventId: string; title: string; label: string; day: string }
  | { kind: "delete"; eventId: string; title: string; label: string; state: "pending" | "deleted" | "kept" | "failed" }
  | { kind: "focus"; title: string; label: string; sessionId: string; runId?: string }
  | { kind: "testprep"; title: string; label: string; eventId: string; day: string }
  | { kind: "view"; title: string; route: string; params?: Record<string, string> };

export interface ChatSource {
  path: string;
  title: string;
}

export type ChatErrorKind = "no-key" | "needs-gemini" | "offline" | "quota" | "busy" | "declined" | "stopped" | "failed";

export interface ChatError {
  kind: ChatErrorKind;
  message: string;
}

export type ChatEntry =
  | { role: "user"; text: string; at: string }
  | {
      role: "assistant";
      text: string;
      at: string;
      cards: ChatCard[];
      sources: ChatSource[];
      /** DeepSeek's reasoning_content: its API wants it back in every later request with tools. */
      reasoning?: string;
      provider?: ProviderId;
      error?: ChatError;
      /** DeepSeek brought up a trigger word in this answer and Gemini could not redo it. */
      unchecked?: boolean;
    };

export interface Conversation {
  id: string;
  title: string;
  created: string;
  updated: string;
  /** A trigger word was seen (message or note): the whole conversation stays on Gemini (plan §9.3). */
  sensitive?: boolean;
  entries: ChatEntry[];
}

export function chatTitle(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > 60 ? `${t.slice(0, 57)}…` : t;
}

export function newConversation(text: string, now: Date): Conversation {
  const at = now.toISOString();
  return { id: `chat-${at.replace(/[-:.TZ]/g, "")}`, title: chatTitle(text), created: at, updated: at, entries: [] };
}

/** One line per thing that happened, so a later "move it to Monday" still knows the event id. */
export function cardMemo(c: ChatCard): string | null {
  switch (c.kind) {
    case "event":
      return `${c.verb} event id="${c.eventId}" (${c.label})`;
    case "delete":
      return `delete of event id="${c.eventId}" ${c.state === "pending" ? "awaits the user's confirmation" : c.state === "kept" ? "cancelled by the user" : c.state}`;
    case "focus":
      return `created Focus "${c.title}" (${c.label})`;
    case "testprep":
      return `checked the Test-Prep of event id="${c.eventId}"`;
    case "view":
      return null;
  }
}

/** The model may imitate the memo of earlier turns; the user must never see it. */
export function stripMemo(text: string): string {
  return text.replace(/\s*\[Done in this turn:[^\]]*\]/g, "");
}

/** Earlier turns as model messages: final texts only, tool rounds are not replayed. */
export function historyMessages(c: Conversation, limit = HISTORY_ENTRIES): Message[] {
  const out: Message[] = [];
  for (const e of c.entries.slice(-limit)) {
    if (e.role === "user") {
      out.push({ role: "user", content: e.text });
      continue;
    }
    const memo = e.cards.map(cardMemo).filter((m): m is string => !!m);
    const text = e.error && !e.text ? `(no answer: ${e.error.kind})` : e.text;
    const content = memo.length ? `${text}\n\n[Done in this turn: ${memo.join("; ")}]` : text;
    out.push({ role: "assistant", content, ...(e.reasoning ? { reasoning: e.reasoning } : {}) });
  }
  return out;
}

/** Reasoning is only ever sent back for the history window, everything else just fills the file. */
function trimReasoning(c: Conversation): Conversation {
  const first = c.entries.length - HISTORY_ENTRIES;
  const entries = c.entries.map((e, i) => {
    if (e.role !== "assistant" || !e.reasoning) return e;
    if (i >= first && e.reasoning.length <= MAX_REASONING_CHARS) return e;
    const { reasoning, ...rest } = e;
    return i >= first ? { ...rest, reasoning: reasoning.slice(0, MAX_REASONING_CHARS) } : rest;
  });
  return { ...c, entries };
}

// ---- chat file ---------------------------------------------------------------------------------------------------

export interface ChatFile {
  /** The chat Home shows; null = the normal Home ("New chat"). */
  activeId: string | null;
  chats: Conversation[];
}

const SPEC: JsonSpec<ChatFile> = {
  version: 1,
  defaults: () => ({ activeId: null, chats: [] }),
  normalize: (raw) => {
    const r = (raw ?? {}) as Partial<ChatFile>;
    return { activeId: typeof r.activeId === "string" ? r.activeId : null, chats: Array.isArray(r.chats) ? r.chats : [] };
  },
};

/** `chats/<device>.json` in the data folder: per device, so two tablets never conflict. */
export class ChatStore {
  constructor(
    private readonly storage: StorageAdapter,
    private readonly deviceId: string,
  ) {}

  private get path(): string {
    return `chats/${this.deviceId}.json`;
  }

  load(): Promise<ChatFile> {
    return readJson(this.storage, this.path, SPEC);
  }

  /** Keeps the newest MAX_CHATS. */
  save(file: ChatFile): Promise<void> {
    const chats = [...file.chats]
      .sort((a, b) => (a.updated < b.updated ? 1 : a.updated > b.updated ? -1 : 0))
      .slice(0, MAX_CHATS)
      .map(trimReasoning);
    const activeId = chats.some((c) => c.id === file.activeId) ? file.activeId : null;
    return writeJson(this.storage, this.path, { activeId, chats }, SPEC);
  }
}
