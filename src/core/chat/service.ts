/** The chat as the UI sees it: current conversation, send, confirm delete, new chat. Pure apart from the injected parts. */

import type { AIRouter } from "../ai/router";
import { calendarDay } from "../clock";
import { chatSystem } from "../prompts/chat";
import { runTurn, type ChatProgress, type TurnResult } from "./agent";
import { ChatStore, historyMessages, newConversation, type ChatCard, type ChatEntry, type ChatFile, type Conversation } from "./model";
import type { ChatHost, ChatTool } from "./tools";
import { tr } from "../i18n";

export interface ChatServiceDeps {
  router: Pick<AIRouter, "chat"> & Partial<Pick<AIRouter, "triggerWord">>;
  host: ChatHost;
  tools: readonly ChatTool[];
  store: ChatStore;
  deleteEvent(id: string): Promise<void>;
}

/** Cards of earlier turns follow a renamed event, or Open and Delete would point at a file that is gone. */
function applyRenames(chat: Conversation, turn: TurnResult): void {
  for (const r of turn.renames)
    for (const e of chat.entries) {
      if (e.role !== "assistant") continue;
      for (const c of e.cards) {
        if ((c.kind !== "event" && c.kind !== "delete" && c.kind !== "testprep") || c.eventId !== r.from) continue;
        c.eventId = r.to;
        if (c.kind !== "testprep") c.title = r.title;
        c.label = c.kind === "testprep" ? c.label : r.label;
        if (c.kind !== "delete") c.day = r.day;
      }
    }
}

export class ChatSession {
  private file: ChatFile | null = null;
  private generation = 0;
  /** Generation of the turn that runs, -1 = none. New chat moves on, so it frees the send at once. */
  private runningGeneration = -1;

  constructor(private readonly d: ChatServiceDeps) {}

  private async data(): Promise<ChatFile> {
    if (!this.file) {
      this.file = await this.d.store.load();
      // Nothing runs yet, so a chat ending on the user's message lost its turn when the app closed.
      for (const c of this.file.chats)
        if (c.entries.at(-1)?.role === "user")
          c.entries.push({ role: "assistant", text: "", at: c.updated, cards: [], sources: [], error: { kind: "failed", message: tr("This turn was cut off when the app closed. What it had done so far stays done.") } });
    }
    return this.file;
  }

  private active(f: ChatFile): Conversation | null {
    return f.chats.find((c) => c.id === f.activeId) ?? null;
  }

  async current(): Promise<Conversation | null> {
    return this.active(await this.data());
  }

  /** Back to the normal Home. A running turn is dropped; what it already wrote keeps its cards in the file. */
  async newChat(): Promise<void> {
    this.generation++;
    const f = await this.data();
    f.activeId = null;
    await this.d.store.save(f);
  }

  /** Null while a turn of the current conversation runs: one turn at a time. */
  async send(text: string, onProgress?: (p: ChatProgress) => void): Promise<{ chat: Conversation; turn: TurnResult; stale: boolean } | null> {
    if (this.runningGeneration === this.generation) return null;
    const generation = ++this.generation;
    this.runningGeneration = generation;
    try {
      return await this.runSend(text, generation, onProgress);
    } finally {
      if (this.runningGeneration === generation) this.runningGeneration = -1;
    }
  }

  private async runSend(text: string, generation: number, onProgress?: (p: ChatProgress) => void): Promise<{ chat: Conversation; turn: TurnResult; stale: boolean }> {
    const f = await this.data();
    const now = this.d.host.now();
    let chat = this.active(f);
    if (!chat) {
      chat = newConversation(text, now);
      f.chats.push(chat);
      f.activeId = chat.id;
    }
    const history = historyMessages(chat);
    chat.entries.push({ role: "user", text, at: now.toISOString() });
    await this.d.store.save(f);
    const conversation = chat;
    let turn: TurnResult;
    try {
      turn = await runTurn({
        router: this.d.router,
        tools: this.d.tools,
        system: chatSystem(calendarDay(now), await this.d.host.today()),
        history,
        user: text,
        sensitive: chat.sensitive,
        onProgress,
        stopped: () => generation !== this.generation,
        onTriggered: async () => {
          conversation.sensitive = true;
          await this.d.store.save(f);
        },
      });
    } catch (e) {
      console.error("[studied-u] chat turn failed", e);
      turn = { text: "", cards: [], sources: [], provider: null, error: { kind: "failed", message: tr("Something went wrong. Send it again.") }, triggered: false, renames: [], toolCalls: [], rounds: 0, usages: [], costUsd: 0 };
    }
    const entry: ChatEntry = {
      role: "assistant",
      text: turn.text,
      at: this.d.host.now().toISOString(),
      cards: turn.cards,
      sources: turn.sources,
      ...(turn.reasoning ? { reasoning: turn.reasoning } : {}),
      ...(turn.provider ? { provider: turn.provider } : {}),
      ...(turn.error ? { error: turn.error } : {}),
      ...(turn.unchecked ? { unchecked: true } : {}),
    };
    applyRenames(chat, turn);
    chat.entries.push(entry);
    chat.updated = entry.at;
    await this.d.store.save(f);
    return { chat, turn, stale: generation !== this.generation };
  }

  private async card(entry: number, card: number): Promise<{ chat: Conversation; card: Extract<ChatCard, { kind: "delete" }> } | null> {
    const chat = this.active(await this.data());
    const e = chat?.entries[entry];
    const c = e?.role === "assistant" ? e.cards[card] : undefined;
    return chat && c?.kind === "delete" && c.state === "pending" ? { chat, card: c } : null;
  }

  /** The only way an event gets deleted from the chat: the user's tap on the confirm card. */
  async confirmDelete(entry: number, card: number): Promise<void> {
    const hit = await this.card(entry, card);
    if (!hit) return;
    try {
      await this.d.deleteEvent(hit.card.eventId);
      hit.card.state = "deleted";
    } catch (e) {
      console.warn("[studied-u] deleting an event failed", e);
      hit.card.state = "failed";
    }
    await this.d.store.save(await this.data());
  }

  async keepEvent(entry: number, card: number): Promise<void> {
    const hit = await this.card(entry, card);
    if (!hit) return;
    hit.card.state = "kept";
    await this.d.store.save(await this.data());
  }
}
