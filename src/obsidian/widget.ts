// The Android home-screen widget's side in Obsidian (android-widget/ in the repo): keeps <data>/widget/<device>.json
// up to date (core/session/widget.ts) and opens today's Daily from the widget's tap link
// obsidian://studied-u?open=daily. Everything reads `p.*` lazily (a data-folder change rebuilds plugin.data).

import type { App, ObsidianProtocolData } from "obsidian";
import { dailyLink, widgetStatus, writeWidgetStatus, type WidgetStatus } from "../core/session/widget";
import { readMergedLog } from "../core/storage/log";
import type { Router } from "../ui/router.svelte";
import type { DataLayer } from "./data";
import type { StudyLoop } from "./loop";

/** What the widget file needs from the plugin (StudiedUPlugin satisfies it). */
export interface WidgetHost {
  app: App;
  data: DataLayer;
  loop: Pick<StudyLoop, "today">;
}

/** Diagnostics for CDP checks (`plugin.widget.debug`). */
export interface WidgetDebug {
  checks: number;
  writes: number;
  last: WidgetStatus | null;
  error: string | null;
}

export class WidgetStatusFile {
  readonly debug: WidgetDebug = { checks: 0, writes: 0, last: null, error: null };
  private timer: number | null = null;
  private running: Promise<void> = Promise.resolve();

  constructor(private readonly p: WidgetHost) {}

  /** Debounced update: a session or a sync writes several log lines in a row. */
  schedule(ms = 2000): void {
    this.cancel();
    this.timer = window.setTimeout(() => {
      this.timer = null;
      void this.update();
    }, ms);
  }

  cancel(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
  }

  /** Recomputes the status from the merged log and writes it if it changed. One update at a time. */
  update(): Promise<void> {
    const run = this.running.then(async () => {
      const { data } = this.p;
      const shared = await data.loadShared();
      const events = (await readMergedLog(data.storage)).events;
      const status = widgetStatus(events, this.p.loop.today(shared), { dayStart: shared.dayStart, vault: this.p.app.vault.getName() });
      this.debug.checks++;
      if (await writeWidgetStatus(data.storage, data.deviceId, status)) this.debug.writes++;
      this.debug.last = status;
      this.debug.error = null;
    });
    this.running = run.catch((e: unknown) => {
      this.debug.error = String(e);
      console.warn("[studied-u] writing the widget status failed", e);
    });
    return this.running;
  }
}

/** What the tap link needs from the plugin. */
export interface LinkHost extends WidgetHost {
  /** Resolves after the first full scan: the Daily plan needs the scanned cards' SR seeds. */
  firstScan: Promise<void>;
  activateView(): Promise<{ router: Router }>;
}

/** obsidian://studied-u?open=daily: today's Daily (resumed or started), Home once it is done. Other links open the app. */
export async function openFromLink(p: LinkHost, params: ObsidianProtocolData): Promise<void> {
  if (params.open !== "daily") return void (await p.activateView());
  await p.firstScan;
  const shared = await p.data.loadShared();
  const target = dailyLink((await readMergedLog(p.data.storage)).events, p.loop.today(shared));
  const { router } = await p.activateView();
  // Tapped again while that Daily is open: keep it, opening it again would drop the answer being typed.
  if (router.route === target.route && (target.route === "home" || router.params.id === target.params.id)) return;
  router.navigate(target.route, target.params);
}
