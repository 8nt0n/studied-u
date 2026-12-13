// Fake Trophies page: every rule, three earned. `trophy=1` in the preview hash shows the toast.
import { TROPHY_RULES } from "../../core/trophies";
import type { TrophyService } from "../vm/trophies";

export function createFakeTrophies(): TrophyService {
  const earned = new Set(["First Daily", "Week Streak", "Reflective"]);
  const vm = (r: (typeof TROPHY_RULES)[number], i: number) => ({ name: r.name, description: r.howTo, icon: r.icon, dateLabel: earned.has(r.name) ? `${10 + i}.10.2026` : null });
  const all = TROPHY_RULES.map(vm);
  return {
    load: async () => ({ earned: all.filter((t) => t.dateLabel), locked: all.filter((t) => !t.dateLabel) }),
    subscribe(fn) {
      const timer = globalThis.location?.hash.includes("trophy=1") ? setTimeout(() => fn(all[0]!), 50) : undefined;
      return () => clearTimeout(timer);
    },
  };
}
