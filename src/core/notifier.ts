// Debounced "something changed" signal: many triggers in a burst (a sync writing several log files) call the
// listeners once. Pure; timers are injected so it is unit-testable.

export interface ChangeNotifier {
  /** Registers a listener; returns the unsubscribe. */
  subscribe(fn: () => void): () => void;
  /** Schedules one call of every listener after `delayMs` (restarts the wait). */
  trigger(): void;
  /** Drops a pending call. */
  cancel(): void;
}

export function createChangeNotifier(
  delayMs: number,
  timers: { set: (fn: () => void, ms: number) => unknown; clear: (id: unknown) => void } = {
    set: (fn, ms) => setTimeout(fn, ms),
    clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  },
): ChangeNotifier {
  const listeners = new Set<() => void>();
  let pending: unknown = null;
  const fire = () => {
    pending = null;
    for (const fn of [...listeners]) {
      try {
        fn();
      } catch (e) {
        console.error("[studied-u] change listener failed", e);
      }
    }
  };
  return {
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    trigger() {
      if (pending !== null) timers.clear(pending);
      pending = timers.set(fire, delayMs);
    },
    cancel() {
      if (pending !== null) timers.clear(pending);
      pending = null;
    },
  };
}
