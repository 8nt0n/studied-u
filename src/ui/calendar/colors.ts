// Square color per DayKind (tokens from tokens.css). Used by squares, legend, selector markers.
import type { DayKind } from "../vm/common";

export const KIND_COLOR: Record<DayKind, string> = {
  missed: "var(--su-missed)",
  g1: "var(--su-g1)",
  g2: "var(--su-g2)",
  g3: "var(--su-g3)",
  g4: "var(--su-g4)",
  "grade-open": "var(--su-grade-open)",
  today: "var(--su-today)",
  exam: "var(--su-exam)",
  future: "var(--su-future)",
};

export const KIND_LABEL: Record<DayKind, string> = {
  missed: "missed",
  g1: "a little done",
  g2: "half done",
  g3: "mostly done",
  g4: "all done plus extra",
  "grade-open": "test, grade missing",
  today: "today",
  exam: "exam",
  future: "upcoming",
};
