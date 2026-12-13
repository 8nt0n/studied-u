// The chat agent against the real services (plan §9.6): ChatHost for the tools, ChatService for Home. Writes go through
// EventNotes, the calendar service (it queues the exam's scope job) and plugin.loop.extras.

import { ChatSession, ChatStore, createChatTools, type ChatHost, type ChatProgress } from "../core/chat";
import { liveScope } from "../core/events";
import { runId } from "../core/session/extras";
import type { ChatService, ChatTurnResult } from "../ui/vm/chat";
import { createCalendarService, type CalendarHost } from "./calendar-service";
import { createStatsService } from "./ui-services";

export function createChatHost(p: CalendarHost): ChatHost {
  const stats = createStatsService(p);
  const calendar = createCalendarService(p);
  return {
    now: () => p.loop.now(),
    today: async () => p.loop.today(await p.data.loadShared()),
    async overview() {
      const s = await p.loop.sidebar();
      return {
        todos: s.todos.map((d) => ({ label: d.label, date: d.date, items: d.items.map((i) => ({ title: i.title, minutes: i.minutes, done: i.done, kind: i.kind })) })),
        streak: s.streak.days,
        upcoming: s.upcoming.map((u) => ({ title: u.title, date: u.date, daysLeft: u.daysLeft })),
      };
    },
    subjects: async () => (await stats.load()).subjects,
    noteDocs: () => p.scanner.notes.values() as Iterable<{ path: string; blocks: { text: string; headingPath: string[] }[] }>,
    async readNote(path) {
      if (!p.scanner.notes.has(path)) return null;
      const f = p.app.vault.getFileByPath(path);
      return f ? p.app.vault.cachedRead(f) : null;
    },
    listEvents: () => p.events.list(),
    async createEvent(input) {
      const r = await calendar.addEvent({ title: input.title, date: input.date, kind: input.type, subject: input.subject ?? null, description: input.description ?? "" });
      if (!r.ok) return r;
      const event = await p.events.get(r.id);
      return event ? { ok: true, event } : { ok: false, errors: ["The event was written but cannot be read back."] };
    },
    updateEvent: (id, patch) => p.events.update(id, patch),
    async createFocus(req) {
      const ctx = await p.loop.context();
      const s = await p.loop.extras.createFocus({ statIds: req.statIds, label: req.label, when: req.when, repeatDays: req.repeatDays }, ctx);
      p.loop.changes.trigger();
      const first = s.scheduledFor ?? ctx.today;
      return { sessionId: s.id, day: first, days: s.repeatDays ?? 1, stats: s.statIds.length, ...(first === ctx.today ? { runId: runId(s.id, ctx.today) } : {}) };
    },
    async testPrep(eventId) {
      const e = await p.events.get(eventId);
      if (!e) return null;
      const ctx = await p.loop.context();
      const known = new Set(ctx.stats.map((s) => s.id));
      const scope = liveScope(e.scope ?? [], known).length;
      if (!scope) return null;
      const plan = p.loop.extras.testPreps(ctx.today, ctx, [e])[0];
      if (!plan) return null;
      return { title: plan.title, minutesNeeded: plan.minutesNeeded, windowDays: plan.windowDays, daysLeft: plan.daysLeft, todayMinutes: plan.plan?.minutes ?? 0, scope };
    },
  };
}

// One session per plugin: Home can come and go (and exist in two tabs) while a turn runs.
const sessions = new WeakMap<object, { session: ChatSession; running: Promise<ChatTurnResult> | null }>();

function sessionOf(p: CalendarHost) {
  let s = sessions.get(p);
  if (!s) {
    const host = createChatHost(p);
    const session = new ChatSession({
      router: p.ai.router,
      host,
      tools: createChatTools(host),
      store: new ChatStore(p.data.storage, p.data.deviceId),
      deleteEvent: (id) => p.events.remove(id),
    });
    s = { session, running: null };
    sessions.set(p, s);
  }
  return s;
}

export function createChatService(p: CalendarHost): ChatService {
  const s = sessionOf(p);
  return {
    load: () => s.session.current(),
    running: () => s.running,
    send(text, onprogress: (x: ChatProgress) => void) {
      if (s.running) return Promise.resolve(null);
      const turn = s.session.send(text, onprogress).then((r) => {
        if (!r) throw new Error("[studied-u] a chat turn is already running");
        return { chat: r.chat, ...(r.stale ? { stale: true } : {}), ...(r.turn.navigate ? { navigate: r.turn.navigate } : {}) };
      });
      s.running = turn;
      const clear = () => {
        if (s.running === turn) s.running = null;
      };
      turn.then(clear, clear);
      return turn;
    },
    newChat() {
      s.running = null;
      return s.session.newChat();
    },
    async confirmDelete(entry, card) {
      await s.session.confirmDelete(entry, card);
      return s.session.current();
    },
    async keepEvent(entry, card) {
      await s.session.keepEvent(entry, card);
      return s.session.current();
    },
    async openSource(path) {
      const clean = path.split("#")[0]!;
      const file = p.app.metadataCache.getFirstLinkpathDest(clean, "") ?? p.app.vault.getFileByPath(clean);
      if (!file) return false;
      await p.openNote(path.includes("#") ? `${file.path}#${path.split("#")[1]}` : file.path);
      return true;
    },
  };
}
