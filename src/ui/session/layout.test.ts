import { describe, expect, it } from "vitest";
import { fakeSession } from "../fake/session";
import type { ProgressState } from "../vm/session";
import { layoutTimeline, progressEnd, TIMELINE } from "./layout";

const subject = (state: ProgressState, ...topics: ProgressState[]) => ({ state, topics: topics.map((s) => ({ state: s })) });

describe("timeline layout", () => {
  it("puts the mockup's rows where TODO.png draws them", () => {
    const layout = layoutTimeline(fakeSession.subjects);
    const ys = layout.rows.map((row) => row.y);
    // Subject dots 201.5 / 502.5 / 802.5; topics measured at 269.5, 348.5, 428.5, 571.5, 653.5 (+-4 px).
    // Mathe's topics sit ~10 px higher in the PNG (859 / 941) than its other blocks suggest.
    const expected = [201.5, 269.5, 348.5, 428.5, 502.5, 571.5, 653.5, 802.5, 870, 950];
    ys.forEach((y, i) => expect(Math.abs(y - expected[i])).toBeLessThanOrEqual(4));
    expect(layout.rows.filter((r) => r.kind === "subject").map((r) => r.y)).toEqual([201.5, 502.5, 802.5]);
    expect(layout.trackTop).toBe(201.5);
    expect(layout.trackBottom).toBeCloseTo(ys[ys.length - 1] + TIMELINE.trackTail);
  });

  it("gives subjects with many topics more room and shrinks everything to fit", () => {
    const big = layoutTimeline([
      subject("active", "active", "pending", "pending", "pending", "pending"),
      subject("pending", "pending"),
      subject("pending", "pending", "pending"),
    ]);
    const ys = big.rows.map((r) => r.y);
    for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeGreaterThan(ys[i - 1] + 40);
    expect(ys[ys.length - 1]).toBeLessThanOrEqual(TIMELINE.maxRowY + 1e-9);
  });

  it("runs the green line through the running subject's block by its time", () => {
    const layout = layoutTimeline(fakeSession.subjects);
    const [informatik, geschichte] = layout.rows.filter((r) => r.kind === "subject");
    expect(progressEnd(layout, 0)).toBe(informatik!.y);
    expect(progressEnd(layout, 1)).toBe(geschichte!.y - TIMELINE.dotRadius);
    expect(progressEnd(layout, 0.5)).toBeCloseTo((informatik!.y + geschichte!.y - TIMELINE.dotRadius) / 2);
  });

  it("doesn't jump when the session switches back to an earlier topic", () => {
    const later = layoutTimeline([subject("active", "pending", "pending", "active"), subject("pending")]);
    const earlier = layoutTimeline([subject("active", "active", "pending", "pending"), subject("pending")]);
    expect(progressEnd(later, 0.3)).toBe(progressEnd(earlier, 0.3));
  });

  it("has no green line before the start and runs to the end when all is done", () => {
    const fresh = layoutTimeline([subject("pending", "pending"), subject("pending")]);
    expect(progressEnd(fresh, 0.5)).toBeNull();
    const done = layoutTimeline([subject("done", "done"), subject("done", "done")]);
    expect(progressEnd(done, 0)).toBe(done.trackBottom);
  });

  it("fills from the subject dot while its first topic hasn't started", () => {
    const layout = layoutTimeline([subject("active", "pending", "pending"), subject("pending")]);
    expect(progressEnd(layout, 0.5)).toBeCloseTo((layout.rows[0].y + layout.rows[3].y - TIMELINE.dotRadius) / 2);
  });
});
