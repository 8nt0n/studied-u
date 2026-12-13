// Preview chat: a scripted answer without any AI. `--state chat=1` opens Home on a conversation with every card type.
import type { Conversation } from "../../core/chat";
import type { ChatService } from "../vm/chat";

const at = "2026-10-23T10:00:00.000Z";

export const DEMO_CHAT: Conversation = {
  id: "chat-demo",
  title: "Demo",
  created: at,
  updated: at,
  entries: [
    { role: "user", text: "Trag Chemie Test am Freitag ein", at },
    {
      role: "assistant",
      text: "Erledigt, der **Chemie Test** steht im Kalender.",
      at,
      sources: [],
      cards: [{ kind: "event", verb: "created", eventId: "2026-11-06 Chemie Test", title: "Chemie Test", label: "Fri 06.11.", day: "2026-11-06" }],
    },
    { role: "user", text: "Was ist RAID 5?", at },
    {
      role: "assistant",
      text: "Laut deiner Notiz verteilt RAID 5 die Daten per Striping über mehrere Platten und speichert zusätzlich Parität:\n- fällt eine Platte aus, lassen sich die Daten zurückrechnen\n- ein Teil der Kapazität geht für die Parität drauf\n\nQuelle: [[Fächer/Informatik/3.1 RAID.md|3.1 RAID]]",
      at,
      sources: [{ path: "Fächer/Informatik/3.1 RAID.md", title: "3.1 RAID" }],
      cards: [],
    },
    { role: "user", text: "Mach mir einen Focus dazu und lösch den Mathe Test", at },
    {
      role: "assistant",
      text: "Der Focus ist in deinen TO-DO’s. Den Mathe Test musst du unten noch bestätigen.",
      at,
      sources: [],
      cards: [
        { kind: "focus", title: "RAID", label: "Fri 23.10., 4 stats", sessionId: "focus-demo", runId: "focus-demo--2026-10-23" },
        { kind: "delete", eventId: "2026-11-02 Mathe Test", title: "Mathe Test", label: "Mon 02.11.", state: "pending" },
      ],
    },
    { role: "user", text: "Und was ist mit Physik?", at },
    { role: "assistant", text: "", at, sources: [], cards: [], error: { kind: "no-key", message: "No AI key is set yet. Add a DeepSeek or Gemini key in Settings › AI." } },
  ],
};

export function createFakeChat(): ChatService {
  let chat: Conversation | null = null;
  const setCard = (entry: number, card: number, state: "deleted" | "kept") => {
    const e = chat?.entries[entry];
    const c = e?.role === "assistant" ? e.cards[card] : undefined;
    if (c?.kind === "delete") c.state = state;
    return Promise.resolve(chat ? structuredClone(chat) : null);
  };
  return {
    load: () => Promise.resolve(chat ? structuredClone(chat) : null),
    running: () => null,
    async send(text, onprogress) {
      chat ??= { id: "chat-fake", title: text, created: at, updated: at, entries: [] };
      chat.entries.push({ role: "user", text, at });
      onprogress({ phase: "tool", tool: "search_notes" });
      await new Promise((r) => window.setTimeout(r, 600));
      chat.entries.push({ role: "assistant", text: "This is the preview: no AI here.", at, sources: [], cards: [] });
      return { chat: structuredClone(chat) };
    },
    async newChat() {
      chat = null;
    },
    confirmDelete: (entry, card) => setCard(entry, card, "deleted"),
    keepEvent: (entry, card) => setCard(entry, card, "kept"),
    openSource: () => Promise.resolve(true),
  };
}
