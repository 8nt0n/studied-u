// Android back button / back gesture while Studied.u is in front (mobile only).
//
// Obsidian's own Capacitor "backButton" handler (app.js) closes the top modal/menu, then the open drawer, then goes
// back in the active leaf's history, and only when there is nothing left it shows "Press back again to exit."
// (a second press within 5 s minimizes the app). Our leaf has no history and the mobile navbar is hidden, so without
// this the back gesture was a dead end. We can't hook into Obsidian's back stack (module-internal), so we listen to
// the same Capacitor event and act only when Obsidian reached that last branch: it created the exit notice for this
// very press. Then we remove the notice and leave Studied.u for another tab instead.
import type { Plugin } from "obsidian";

interface ListenerHandle {
  remove(): Promise<void> | void;
}

interface CapacitorAppPlugin {
  addListener(event: "backButton", callback: () => void): Promise<ListenerHandle> | ListenerHandle;
}

interface CapacitorGlobal {
  Plugins?: { App?: CapacitorAppPlugin };
}

/** How long after a back press the exit notice may appear and still count as Obsidian's answer to that press. */
const NOTICE_WINDOW_MS = 300;

export interface BackButtonOptions {
  /** True while Studied.u is the active leaf with no drawer open (the state in which back should leave). */
  isStudiedUInFront(): boolean;
  leave(): void;
  /** A note opened from Studied.u is in front: go back to the app. False = nothing to do. */
  returnToApp(): boolean;
}

export function registerBackButton(plugin: Plugin, options: BackButtonOptions): void {
  const capApp = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor?.Plugins?.App;
  if (!capApp) return;

  let lastNotice: { el: HTMLElement; at: number } | null = null;
  const takeNotices = (records: MutationRecord[]): void => {
    for (const record of records) {
      for (const node of Array.from(record.addedNodes)) {
        if (!(node instanceof HTMLElement)) continue;
        const notice = node.classList.contains("notice") ? node : node.querySelector<HTMLElement>(".notice");
        if (notice) lastNotice = { el: notice, at: Date.now() };
      }
    }
  };
  const observer = new MutationObserver(takeNotices);
  observer.observe(document.body, { childList: true, subtree: true });
  plugin.register(() => observer.disconnect());

  const onBack = (): void => {
    const pressedAt = Date.now();
    // Obsidian's listener was registered first, but don't rely on the order: decide once both have run.
    window.setTimeout(() => {
      takeNotices(observer.takeRecords());
      const notice = lastNotice;
      if (!notice || !notice.el.isConnected || notice.at < pressedAt - NOTICE_WINDOW_MS) return;
      const inFront = options.isStudiedUInFront();
      if (!inFront && !options.returnToApp()) return;
      notice.el.remove();
      lastNotice = null;
      if (inFront) options.leave();
    }, 50);
  };

  let handle: ListenerHandle | null = null;
  let unloaded = false;
  void Promise.resolve(capApp.addListener("backButton", onBack)).then((h) => {
    if (unloaded) void h.remove();
    else handle = h;
  });
  plugin.register(() => {
    unloaded = true;
    if (handle) void handle.remove();
  });
}
