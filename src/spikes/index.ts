// Phase 0 spikes (plan §12, results in docs/spikes.md). Dev-only: the commands exist only while the devMode
// setting is on. Trigger via CDP, e.g.
//   app.commands.executeCommandById('studied-u:dev-spike-anchors')
// then poll window.__suSpike.anchors ({ status: 'running' | 'done' | 'error', result | error }).
import type { App, Plugin } from "obsidian";
import { runAiSpike } from "./spike-ai";
import { runAnchorSpike } from "./spike-anchors";
import { runAudioSpike } from "./spike-audio";
import { clearTaskOverlay, runHtmlTaskSpike } from "./spike-html-task";

interface SpikeState {
  status: "running" | "done" | "error";
  ms?: number;
  result?: unknown;
  error?: string;
}

type SpikeWindow = Window & { __suSpike?: Record<string, SpikeState | (() => void)> };

const SPIKES: { id: string; key: string; name: string; run: (app: App) => Promise<unknown> }[] = [
  { id: "dev-spike-anchors", key: "anchors", name: "Studied.u dev: spike 2 anchors", run: runAnchorSpike },
  { id: "dev-spike-ai", key: "ai", name: "Studied.u dev: spike 3 AI plumbing + PDF", run: runAiSpike },
  { id: "dev-spike-audio", key: "audio", name: "Studied.u dev: spike 4 audio", run: runAudioSpike },
  { id: "dev-spike-html-task", key: "htmlTask", name: "Studied.u dev: spike 5 HTML task sandbox", run: runHtmlTaskSpike },
];

export function registerDevSpikes(plugin: Plugin): void {
  const w = window as SpikeWindow;
  const state = (w.__suSpike ??= {});
  state.clearOverlay = clearTaskOverlay;
  for (const spike of SPIKES) {
    plugin.addCommand({
      id: spike.id,
      name: spike.name,
      callback: () => {
        const t0 = performance.now();
        state[spike.key] = { status: "running" };
        spike
          .run(plugin.app)
          .then((result) => {
            state[spike.key] = { status: "done", ms: Math.round(performance.now() - t0), result };
            console.log(`[studied-u] spike ${spike.key} done`, result);
          })
          .catch((e: unknown) => {
            state[spike.key] = { status: "error", ms: Math.round(performance.now() - t0), error: String(e) };
            console.error(`[studied-u] spike ${spike.key} failed`, e);
          });
      },
    });
  }
  plugin.register(() => {
    clearTaskOverlay();
    delete w.__suSpike;
  });
}
