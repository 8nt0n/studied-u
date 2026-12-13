// Agent chat on Home (plan §8.1, §9.6). The conversation types live in core; the UI renders them as they are.
import type { ChatProgress, Conversation } from "../../core/chat";

export type { ChatCard, ChatEntry, ChatError, ChatProgress, ChatSource, Conversation } from "../../core/chat";

export interface ChatTurnResult {
  chat: Conversation;
  /** A tool asked to go there (open_event, open_view). */
  navigate?: { route: string; params?: Record<string, string> };
  /** New chat dropped this turn: nothing of it belongs on screen. */
  stale?: boolean;
}

export interface ChatService {
  /** The chat to show, or null for the normal Home. */
  load(): Promise<Conversation | null>;
  /** A turn started before Home was left, or null. */
  running(): Promise<ChatTurnResult> | null;
  /** Null while a turn runs: the text was not sent. */
  send(text: string, onprogress: (p: ChatProgress) => void): Promise<ChatTurnResult | null>;
  newChat(): Promise<void>;
  /** The user's tap on Delete. Nothing else deletes an event. */
  confirmDelete(entry: number, card: number): Promise<Conversation | null>;
  keepEvent(entry: number, card: number): Promise<Conversation | null>;
  /** Opens the note; false when it does not exist (never creates one). */
  openSource(path: string): Promise<boolean>;
}
