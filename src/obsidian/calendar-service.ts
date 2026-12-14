// Real CalendarService (src/ui/vm/calendar.ts) on event notes (plan §7.1/7.2): day squares from the core day records
// + exams, month circles, Standing = scope stats grouped by topic with FSRS mastery, exam readiness, grade/upload/
// scope writes, "+ Event", and the resolve_scope AI job (plan §6.2) queued on exam creation.

import { studyDayStart } from "../core/clock";
import type { ExamAnalysisRecord } from "../core/exams/apply";
import { descriptionOf, embedsOf, eventIdsByDay, examDays, liveScope, runResolveScope, scopeTree, subjectsForScope, type EventRecord, type ScopeNode } from "../core/events";
import { examReadiness, fsrsMastery } from "../core/fsrs/model";
import type { JobHandler } from "../core/jobs/queue";
import { SECRET_IDS } from "../core/secrets";
import { packTitleOf } from "../core/packs";
import { firstActiveDay } from "../core/session/calendar";
import { packsByExam } from "../core/session/extras";
import { flaggedTasks } from "../core/tasks/bank";
import { buildOverview, type OverviewSubject } from "../core/stats/overview";
import type { CalendarEventVM, CalendarService, CalendarVM, EventPackVM, ScopeOptionVM, StandingNodeVM } from "../ui/vm/calendar";
import { calendarMonths, dateLabel, monthVM, weekdayName } from "./home-vm";
import type { EventNotes } from "./events";
import { readAnalysis } from "../core/exams/apply";
import { analysisVM, type ExamAnalyzer } from "./exam-analysis";
import type { LoopContext } from "./loop";
import type { UiServiceHost } from "./ui-services";
import { tr } from "../core/i18n";

export const RESOLVE_SCOPE_JOB = "resolve_scope";

export interface CalendarHost extends UiServiceHost {
  events: EventNotes;
  exams: ExamAnalyzer;
}

/** Subject overview (all subjects, FSRS mastery) as on the Stats page. */
export function overviewOf(p: UiServiceHost, ctx: LoopContext, only?: ReadonlySet<string>): OverviewSubject[] {
  const index = p.scanner.subjectIndex();
  const tiers = new Map(ctx.stats.map((s) => [s.id, s.tier]));
  const mastery = fsrsMastery(ctx.snapshot, { now: p.loop.now(), tierOf: (id) => tiers.get(id), retention: ctx.shared.retention });
  const subjects = (index?.subjects ?? []).map((s) => ({ id: s.id, name: s.name, areas: s.areas.map((a) => ({ id: a.id, name: a.name })) }));
  const stats = only ? ctx.stats.filter((s) => only.has(s.id)) : [...ctx.stats];
  return buildOverview({ subjects, stats, assignments: ctx.assignments ?? {}, mastery });
}

function standingOf(nodes: readonly ScopeNode[], depth = 0): StandingNodeVM[] {
  return nodes.map((n) => ({ id: n.id, label: n.label, mastery: n.mastery, expanded: depth === 0 && nodes.length === 1, children: standingOf(n.children, depth + 1) }));
}

export function optionsOf(nodes: readonly ScopeNode[]): ScopeOptionVM[] {
  return nodes.map((n) => ({ id: n.id, label: n.label, mastery: n.mastery, statIds: n.statIds, ...(n.statId ? { statId: n.statId } : {}), children: optionsOf(n.children) }));
}

function subjectTree(p: UiServiceHost, ctx: LoopContext, subject: string | undefined): ScopeNode[] {
  return scopeTree(subjectsForScope(overviewOf(p, ctx), subject));
}

function hasAiKey(p: UiServiceHost): boolean {
  return !!(p.data.secrets.get(SECRET_IDS.deepseek) || p.data.secrets.get(SECRET_IDS.gemini));
}

/** The resolve_scope job: description + the subject's topic tree → stat ids, written only if the scope is still empty. */
export function resolveScopeHandler(p: CalendarHost): JobHandler {
  return async (job) => {
    const id = String(job.payload.id ?? "");
    const event = await p.events.get(id);
    if (!event || event.type !== "exam" || event.scope?.length) return;
    const ctx = await p.loop.context();
    const tree = subjectTree(p, ctx, event.subject);
    if (!tree.length) return;
    const name = p.scanner.subjectIndex()?.subjects.find((s) => s.id === event.subject)?.name ?? event.subject ?? "";
    const r = await runResolveScope(p.ai.router, { title: event.title, date: event.date, subjectName: name, subjectId: event.subject, description: descriptionOf(event.body), tree });
    const now = await p.events.get(id);
    if (now && !now.scope?.length && r.statIds.length) await p.events.setScope(id, r.statIds);
  };
}

export function createCalendarService(p: CalendarHost): CalendarService {
  const subjectName = (id: string | undefined) => (id ? (p.scanner.subjectIndex()?.subjects.find((s) => s.id === id)?.name ?? id) : null);

  // Pack titles from the last import on this device; elsewhere the folder name without its date.
  const packTitle = (folder: string) => p.packs?.title(folder) ?? packTitleOf(folder);

  /** Exam id → its quiz packs with the number of tasks that can be practised. */
  function examPacks(ctx: LoopContext): Map<string, EventPackVM[]> {
    const counts = packsByExam(Object.values(ctx.tasks).flat(), flaggedTasks(ctx.events));
    return new Map([...counts].map(([exam, byFolder]) => [exam, [...byFolder].sort().map(([folder, tasks]) => ({ folder, title: packTitle(folder), tasks }))]));
  }

  function eventVM(e: EventRecord, ctx: LoopContext, record: ExamAnalysisRecord | null, packs?: EventPackVM[]): CalendarEventVM {
    const scope = e.scope ?? [];
    // Deleted stats stay in the note but count neither in Standing nor in the readiness (they would read as R = 0).
    const live = liveScope(scope, new Set(ctx.stats.map((s) => s.id)));
    const standing = live.length ? standingOf(scopeTree(overviewOf(p, ctx, new Set(live)))) : [];
    return {
      id: e.id,
      kind: e.type,
      title: e.title,
      subject: subjectName(e.subject),
      date: e.date,
      weekday: weekdayName(e.date),
      dateLabel: dateLabel(e.date),
      descriptionLabel: tr("User-Description"),
      description: descriptionOf(e.body),
      standingLabel: tr("Standing"),
      standingNote: tr("(taken from your stats)"),
      standing,
      grade: e.grade ?? null,
      attachments: embedsOf(e.body),
      scope,
      readiness: e.type === "exam" && live.length ? examReadiness(ctx.snapshot, live, studyDayStart(e.date, ctx.shared.dayStart)) : null,
      analysis: record ? analysisVM(record) : null,
      analyzeBlock: e.type === "exam" ? p.exams.blockedReason() : null,
      ...(packs?.length ? { packs } : {}),
    };
  }

  return {
    async load(): Promise<CalendarVM> {
      const [ctx, events] = await Promise.all([p.loop.context(), p.events.list()]);
      const since = firstActiveDay(ctx.events);
      const exams = examDays(events);
      const eventIds = eventIdsByDay(events);
      const keys = calendarMonths(ctx.today, since, events.map((e) => e.date));
      const records = await Promise.all(events.map((e) => (e.type === "exam" ? readAnalysis(p.data.storage, e.id) : Promise.resolve(null))));
      return {
        today: ctx.today,
        title: tr("Calendar"),
        months: keys.map((key) => monthVM(ctx.today, ctx.records, since, exams, { key, eventIds })),
        legend: { lessLabel: tr("Less"), moreLabel: tr("More"), kinds: ["missed", "g1", "g2", "g3", "g4"] },
        events: (() => {
          const packs = examPacks(ctx);
          return events.map((e, i) => eventVM(e, ctx, records[i] ?? null, packs.get(e.id)));
        })(),
        subjects: (p.scanner.subjectIndex()?.subjects ?? []).filter((s) => !s.hidden).map((s) => ({ id: s.id, name: s.name })),
      };
    },
    async setGrade(id, points) {
      await p.events.setGrade(id, points);
    },
    async addEvent(input) {
      const r = await p.events.create({ title: input.title, date: input.date, type: input.kind, subject: input.subject, description: input.description });
      if (!r.ok) return r;
      // AI scope (plan §6.2): queued on the main device when a key exists; otherwise the scope is ticked by hand.
      if (r.event.type === "exam" && r.event.subject && p.settings.isMainDevice && hasAiKey(p))
        await p.stats.queue.enqueue({ kind: RESOLVE_SCOPE_JOB, key: `${RESOLVE_SCOPE_JOB}:${r.event.id}`, label: tr("Exam scope: {title}", { title: r.event.title }), payload: { id: r.event.id } });
      return { ok: true, id: r.event.id };
    },
    upload: (id, files) => p.events.addAttachments(id, files),
    practisePack: async (folder) => (p.packs ? p.packs.practise(folder) : { message: tr("Quiz packs are not loaded.") }),
    analyze: (id, onProgress) => p.exams.analyze(id, onProgress),
    async scopeEditor(id) {
      const event = await p.events.get(id);
      if (!event) return { nodes: [], scope: [], note: tr("Event note not found.") };
      const ctx = await p.loop.context();
      const nodes = optionsOf(subjectTree(p, ctx, event.subject));
      const pending = p.stats.queue.snapshot().jobs.some((j) => j.kind === RESOLVE_SCOPE_JOB && j.payload.id === id && (j.status === "queued" || j.status === "running"));
      const note = !nodes.length
        ? event.subject
          ? tr("This subject has no stats yet: accept some in Review first.")
          : tr("No stats yet.")
        : pending
          ? tr("The AI is still choosing the scope from your description; saving now keeps your choice.")
          : null;
      return { nodes, scope: event.scope ?? [], note };
    },
    setScope: (id, statIds) => p.events.setScope(id, statIds),
  };
}
