import { describe, expect, it, vi } from "vitest";
import { createChangeNotifier } from "../../src/core/notifier";

describe("createChangeNotifier (Home refresh on loop data changes)", () => {
  it("calls listeners once per burst, after the delay; unsubscribe and cancel work", () => {
    vi.useFakeTimers();
    try {
      const n = createChangeNotifier(300);
      const a = vi.fn();
      const b = vi.fn();
      n.subscribe(a);
      const offB = n.subscribe(b);
      n.trigger();
      vi.advanceTimersByTime(200);
      n.trigger();
      vi.advanceTimersByTime(299);
      expect(a).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(a).toHaveBeenCalledTimes(1);
      expect(b).toHaveBeenCalledTimes(1);
      offB();
      n.trigger();
      n.cancel();
      vi.advanceTimersByTime(1000);
      n.trigger();
      vi.advanceTimersByTime(300);
      expect(a).toHaveBeenCalledTimes(2);
      expect(b).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
