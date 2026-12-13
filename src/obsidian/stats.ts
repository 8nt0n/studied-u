// Obsidian glue for the stats pipeline (src/core/stats/pipeline.ts): scanned notes and anchor writing come from the
// VaultScanner, AI calls from the router, files from the data folder. Only the main device writes or runs jobs.

import { statSource } from "../core/tasks/source";
import { profileText, readProfile } from "../core/exams/profile";
import type { PodcastStudio } from "../core/podcast/build";
import type { JobHandler } from "../core/jobs/queue";
import { SECRET_IDS } from "../core/secrets";
import { StatsPipeline } from "../core/stats/pipeline";
import type { AIRouter } from "../core/ai/router";
import { TaskBank } from "../core/tasks/bank";
import { TaskService } from "../core/tasks/service";
import type { DataLayer } from "./data";
import type { VaultScanner } from "./scanner";

/**
 * The pipeline plus the task service (core/tasks): its generate_tasks / explain jobs run on the pipeline's queue,
 * tasks go to this device's tasks/<subject>/<device>.json. The service reads stats and source blocks lazily.
 */
export function createStatsPipeline(o: {
  data: DataLayer;
  scanner: VaultScanner;
  router: AIRouter;
  isMain: () => boolean;
  /** After an accept that created stats (card links changed): re-import tasks, queue a note batch of AI tasks. */
  onAccepted?: (file: string) => void;
  /** More job handlers on the same queue (main device only), e.g. resolve_scope (src/obsidian/calendar-service.ts). */
  moreHandlers?: () => Record<string, JobHandler>;
  studio?: PodcastStudio;
}): StatsPipeline & { tasks: TaskService } {
  const { data, scanner } = o;
  let pipeline!: StatsPipeline;
  const tasks = new TaskService({
    bank: new TaskBank(data.storage, data.deviceId),
    router: o.router,
    queue: () => pipeline.queue,
    stat: (id) => pipeline.stats.get(id),
    statsOfFile: (file) => pipeline.stats.byFile(file),
    source: (stat) => {
      const blocks = scanner.notes.get(stat.file)?.blocks;
      const s = blocks ? statSource(blocks, stat.anchor) : null;
      return s ? { file: stat.file, headingPath: s.headingPath, text: s.text } : null;
    },
    subjectName: (id) => scanner.subjectIndex()?.subjects.find((s) => s.id === id)?.name ?? id,
    teacherProfile: async (id) => profileText(await readProfile(data.storage, id)),
    knownTraps: (id) => pipeline.stats.stats.filter((s) => s.kind === "skill" && s.subject === id && s.status === "active").map((s) => s.text),
    ...(o.studio ? { studio: o.studio } : {}),
  });
  pipeline = new StatsPipeline({
    extraHandlers: () => ({ ...tasks.handlers(), ...(o.moreHandlers?.() ?? {}) }),
    storage: data.storage,
    deviceId: data.deviceId,
    router: o.router,
    notes: () => scanner.notes,
    subjects: () => scanner.subjectIndex(),
    isMain: o.isMain,
    isAnchorOnly: (p) => scanner.isAnchorOnly(p),
    anchors: {
      write: (block, taken) => scanner.writeAnchor(block, taken),
      reanchor: (action, taken) => scanner.reanchorDuplicate(action, taken),
      appendSkills: (lines, taken) => scanner.appendSkills(lines, taken),
    },
    // Off-peak only matters when DeepSeek is actually used.
    deferBulk: async () => (await data.loadShared()).ai.deferBulkOffPeak && !!data.secrets.get(SECRET_IDS.deepseek),
    schedule: (fn, ms) => {
      const h = window.setTimeout(fn, ms);
      return () => window.clearTimeout(h);
    },
  });
  const accept = pipeline.accept.bind(pipeline);
  pipeline.accept = async (...args: Parameters<StatsPipeline["accept"]>) => {
    const r = await accept(...args);
    if (r.created.length) o.onAccepted?.(args[0]);
    return r;
  };
  return Object.assign(pipeline, { tasks });
}
