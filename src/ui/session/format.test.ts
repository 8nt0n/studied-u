import { describe, expect, it } from "vitest";
import { clock, subjectTimeLabel, topicTimeLabel } from "./format";

describe("timeline labels", () => {
  it("formats a clock", () => {
    expect(clock(79)).toBe("1:19");
    expect(clock(5)).toBe("0:05");
    expect(clock(0)).toBe("0:00");
    expect(clock(4.2)).toBe("0:05");
    expect(clock(-3)).toBe("0:00");
    expect(clock(600)).toBe("10:00");
  });

  it("spells subject headers like TODO.png", () => {
    expect(subjectTimeLabel("active", 480, 79)).toBe("1:19 min");
    expect(subjectTimeLabel("pending", 180, 180)).toBe("3 min");
    expect(subjectTimeLabel("pending", 270, 270)).toBe("4:30 min");
    expect(subjectTimeLabel("done", 240, 0)).toBe("0:00 min");
  });

  it("spells topic rows like TODO.png", () => {
    expect(topicTimeLabel("done", 120, 0)).toBe("0:00min");
    expect(topicTimeLabel("active", 50, 36)).toBe("0:36min");
    expect(topicTimeLabel("active", 50, 5)).toBe("0:05min");
    expect(topicTimeLabel("pending", 60, 60)).toBe("1min");
    expect(topicTimeLabel("pending", 120, 120)).toBe("2min");
  });
});
