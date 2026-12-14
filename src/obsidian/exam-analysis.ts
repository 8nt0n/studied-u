// Exam analysis in Obsidian (plan §7.3): pages of the uploaded exam as images (PDF via pdf.js, photos downscaled), the
// exam_analysis job on the stats queue (main device), effects from core/exams, progress for the event panel.

import { loadPdfJs, type App, type TFile } from "obsidian";
import type { Attachment } from "../core/ai/types";
import { embedsOf, liveScope, type EventRecord } from "../core/events";
import { ANALYZABLE_RE, applyExamAnalysis, EXAM_ANALYSIS_JOB, EXAM_IMAGE_SIDE, EXAM_PAGE_LIMIT, fitSize, pageLimitWarning, runExamAnalysis, type ExamAnalysisRecord, type ExamRun } from "../core/exams";
import type { JobHandler } from "../core/jobs/queue";
import { rateExamScore } from "../core/fsrs/rating";
import { SECRET_IDS } from "../core/secrets";
import { isoTimestamp } from "../core/clock";
import { TaskBank } from "../core/tasks/bank";
import type { ExamAnalysisVM } from "../ui/vm/calendar";
import type { EventNotes } from "./events";
import { dateLabel } from "./home-vm";
import type { UiServiceHost } from "./ui-services";
import { tr } from "../core/i18n";

export interface ExamHost extends UiServiceHost {
  events: EventNotes;
}

function canvasOf(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = createEl("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2d canvas");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  return { canvas, ctx };
}

function attachment(canvas: HTMLCanvasElement, mimeType: string, name: string): Attachment {
  const data = canvas.toDataURL(mimeType, 0.85).split(",")[1];
  if (!data) throw new Error(`could not encode ${name}`);
  return { mimeType, data, name };
}

/** Attachment files → page images, at most EXAM_PAGE_LIMIT. `total` counts all pages, also the ones left out. */
export async function renderExamPages(app: App, files: readonly TFile[], onPage: (n: number) => void): Promise<{ images: Attachment[]; total: number }> {
  const images: Attachment[] = [];
  let total = 0;
  for (const file of files) {
    const data = await app.vault.readBinary(file);
    if (file.extension.toLowerCase() === "pdf") {
      const pdfjs = (await loadPdfJs()) as { getDocument(o: { data: Uint8Array }): { promise: Promise<PdfDoc> } };
      const doc = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise;
      total += doc.numPages;
      for (let n = 1; n <= doc.numPages && images.length < EXAM_PAGE_LIMIT; n++) {
        onPage(images.length + 1);
        const page = await doc.getPage(n);
        const base = page.getViewport({ scale: 1 });
        const scale = EXAM_IMAGE_SIDE / Math.max(base.width, base.height);
        const viewport = page.getViewport({ scale });
        const { canvas, ctx } = canvasOf(Math.ceil(viewport.width), Math.ceil(viewport.height));
        await page.render({ canvasContext: ctx, viewport }).promise;
        images.push(attachment(canvas, "image/png", `${file.name} p${n}`));
      }
      await doc.destroy?.();
    } else {
      total++;
      if (images.length >= EXAM_PAGE_LIMIT) continue;
      onPage(images.length + 1);
      const bitmap = await createImageBitmap(new Blob([data]));
      const size = fitSize(bitmap.width, bitmap.height);
      const { canvas, ctx } = canvasOf(size.width, size.height);
      ctx.drawImage(bitmap, 0, 0, size.width, size.height);
      bitmap.close();
      images.push(attachment(canvas, "image/jpeg", file.name));
    }
  }
  return { images, total };
}

interface PdfDoc {
  numPages: number;
  getPage(n: number): Promise<PdfPage>;
  destroy?(): Promise<void>;
}

interface PdfViewport {
  width: number;
  height: number;
}

interface PdfPage {
  getViewport(o: { scale: number }): PdfViewport;
  render(o: { canvasContext: CanvasRenderingContext2D; viewport: PdfViewport }): { promise: Promise<void> };
}

export function analysisVM(r: ExamAnalysisRecord): ExamAnalysisVM {
  const graded = r.questions.filter((q) => q.got !== null && q.max !== null);
  return {
    dateLabel: dateLabel(r.at.slice(0, 10)),
    pages: r.pages,
    legibility: r.legibility,
    legibilityNote: r.legibilityNote,
    points: { got: graded.reduce((a, q) => a + q.got!, 0), max: graded.reduce((a, q) => a + q.max!, 0) },
    questions: r.questions.map(({ label, got, max, summary, comment, operator }) => ({ label, got, max, summary, comment, operator })),
    weak: Object.entries(r.scores)
      .filter(([, s]) => rateExamScore(s) === 1)
      .sort((a, b) => a[1] - b[1])
      .map(([id, score]) => ({ text: r.statTexts[id] ?? id, score })),
    calibration: r.calibration.map(({ text, mastery, score }) => ({ text, mastery, score })),
    skills: r.skills.map((s) => s.text),
    tasks: r.taskIds.length,
    warnings: [...r.warnings, ...(r.unmapped.length ? [`No stat fits ${r.unmapped.join(", ")}: no evidence or task for it.`] : [])],
  };
}

const jobKey = (id: string) => `${EXAM_ANALYSIS_JOB}:${id}`;

export class ExamAnalyzer {
  private readonly progress = new Map<string, (text: string) => void>();
  /** Answer whose effects failed: a job retry reuses it instead of paying for the pages again. */
  private readonly pending = new Map<string, { run: ExamRun; pages: number; total: number; files: string }>();
  /** Per-run facts for dev checks (`plugin.exams.last`). */
  last: { images: { name?: string; kb: number }[]; total: number; calls: number; costUsd: number } | null = null;

  constructor(private readonly p: ExamHost) {}

  /** Why Analyze can't run on this device; null = it can. */
  blockedReason(): string | null {
    const { p } = this;
    if (!p.data.secrets.get(SECRET_IDS.deepseek) && !p.data.secrets.get(SECRET_IDS.gemini)) return tr("Analyzing an exam needs an AI key: add one in Settings › AI.");
    if (!p.settings.isMainDevice) return tr("Exam analysis runs on your main device: open this exam there, or turn on “Main device” in Settings › Device & data.");
    return null;
  }

  private files(event: EventRecord): TFile[] {
    const out: TFile[] = [];
    for (const path of embedsOf(event.body)) {
      if (!ANALYZABLE_RE.test(path)) continue;
      const f = this.p.app.vault.getFileByPath(path) ?? this.p.app.metadataCache.getFirstLinkpathDest(path, event.path);
      if (f) out.push(f);
    }
    return out;
  }

  /** Queues the job and waits for its end. Never rejects: the panel shows the message. */
  async analyze(id: string, onProgress: (text: string) => void): Promise<{ ok: boolean; message: string }> {
    const { p } = this;
    const blocked = this.blockedReason();
    if (blocked) return { ok: false, message: blocked };
    const event = await p.events.get(id);
    if (!event) return { ok: false, message: tr("Event note not found.") };
    if (!event.subject) return { ok: false, message: tr("Give the exam a subject first: its stats and teacher profile depend on it.") };
    if (!this.files(event).length) return { ok: false, message: tr("Upload the graded exam first (PDF or photos).") };
    onProgress(tr("Queued…"));
    this.progress.set(id, onProgress);
    try {
      const job = await p.stats.queue.enqueue({ kind: EXAM_ANALYSIS_JOB, key: jobKey(id), label: tr("Exam analysis: {title}", { title: event.title }), payload: { id } });
      const error = await new Promise<string | null>((resolve) => {
        const off = p.stats.queue.subscribe((s) => {
          const j = s.jobs.find((x) => x.id === job.id);
          if (j && j.status !== "done" && j.status !== "failed") return;
          queueMicrotask(() => off());
          resolve(j?.status === "failed" ? (j.error ?? "unknown error") : null);
        });
      });
      if (error) return { ok: false, message: tr("The analysis failed: {0}", { "0": error.replace(/^\[studied-u\] /, "") }) };
      return { ok: true, message: tr("Analysis done.") };
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) };
    } finally {
      this.progress.delete(id);
    }
  }

  handler(): JobHandler {
    return async (job) => {
      const { p } = this;
      const id = String(job.payload.id ?? "");
      const say = (t: string) => this.progress.get(id)?.(t);
      const event = await p.events.get(id);
      if (!event?.subject) return;
      const subject = event.subject;
      const files = this.files(event);
      if (!files.length) return;
      const ctx = await p.loop.context();
      const open = ctx.stats.filter((s) => s.status === "active" || s.status === "check");
      const live = new Set(liveScope(event.scope ?? [], new Set(open.map((s) => s.id))));
      const stats = open.filter((s) => s.subject === subject && (!live.size || live.has(s.id) || s.kind === "skill"));
      const subjectName = p.scanner.subjectIndex()?.subjects.find((s) => s.id === subject)?.name ?? subject;
      // A saved answer only counts for the same upload.
      const upload = files.map((f) => `${f.path}:${f.stat.mtime}`).join("|");
      let done = this.pending.get(id);
      if (done?.files !== upload) {
        const { images, total } = await renderExamPages(p.app, files, (n) => say(tr("Preparing page {n}…", { n })));
        say(tr("Reading {n} page with the AI…|Reading {n} pages with the AI…", { n: images.length }));
        const run = await runExamAnalysis(p.ai.router, { examId: id, title: event.title, date: event.date, subjectId: subject, subjectName, stats, images });
        this.last = { images: images.map((i) => ({ name: i.name, kb: Math.round((i.data.length * 0.75) / 1024) })), total, calls: run.calls, costUsd: run.costUsd };
        done = { run, pages: images.length, total, files: upload };
        this.pending.set(id, done);
      }
      const { run, pages, total } = done;
      say(tr("Saving the results…"));
      const limit = pageLimitWarning(total);
      await applyExamAnalysis(
        {
          storage: p.data.storage,
          log: p.data.log,
          bank: new TaskBank(p.data.storage, p.data.deviceId),
          addSkills: (items) => p.stats.addSkills(items),
          writeNote: (noteId, section) => p.events.setAnalysis(noteId, section),
          now: () => isoTimestamp(p.loop.now()),
        },
        {
          event: { id, path: event.path, date: event.date, subject, subjectName },
          run,
          pages,
          stats: open,
          events: ctx.events,
          dayStart: ctx.shared.dayStart,
          seeds: ctx.seeds,
          warnings: limit ? [limit] : [],
        },
      );
      this.pending.delete(id);
      p.loop.changes.trigger();
      void p.trophies.sync().catch((e: unknown) => console.warn("[studied-u] trophy check failed", e));
    };
  }
}
