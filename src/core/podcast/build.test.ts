import { describe, expect, it, vi } from "vitest";
import type { Task } from "../model/task";
import { validateTask } from "../tasks/validate";
import { recordPodcast, type PodcastStudio } from "./build";
import { encodeMp3 } from "./mp3";

const script = {
  title: "Wasserfallmodell",
  turns: [
    { speaker: 0 as const, text: "Was ist das?" },
    { speaker: 1 as const, text: "Ein Modell mit festen Phasen." },
  ],
  points: [
    { text: "Phasen nacheinander", turn: 1 },
    { text: "Fehler kommen spät", turn: 1 },
  ],
};

/** One second of tone as raw PCM, base64. */
function tone(): string {
  const pcm = Int16Array.from({ length: 24000 }, (_, i) => Math.round(Math.sin(i / 8) * 9000));
  return btoa(String.fromCharCode(...new Uint8Array(pcm.buffer)));
}

function studio(over: Partial<PodcastStudio> = {}): PodcastStudio & { saved: Map<string, Uint8Array> } {
  const saved = new Map<string, Uint8Array>();
  return {
    saved,
    available: () => true,
    speak: async () => ({ ok: true, value: { data: tone(), mimeType: "audio/L16;rate=24000" }, usage: { provider: "gemini", model: "m", inTokens: 1, outTokens: 1 } }),
    saveAudio: async (path, bytes) => void saved.set(path, bytes),
    ...over,
  };
}

describe("recordPodcast", () => {
  it("makes a valid task and saves its audio as MP3", async () => {
    const st = studio();
    const speak = vi.spyOn(st, "speak");
    const task = await recordPodcast(st, "su-abc123", script, "2026-11-01T10:00:00Z");
    expect(validateTask(task as Task)).toEqual([]);
    expect(task.payload.durationMs).toBe(1000);
    expect(task.estSeconds).toBe(26);
    expect(task.statIds).toEqual(["su-abc123"]);
    expect(task.payload.audio).toBe(`audio/${task.id}.mp3`);
    expect(st.saved.get(task.payload.audio)?.[0]).toBe(0xff);
    expect(speak.mock.calls[0]![0].map((t) => t.speaker)).toEqual(["Lina", "Tom"]);
  });

  it("retries a provider failure, not unreadable audio", async () => {
    const down = studio({ speak: async () => ({ ok: false, reason: "http", detail: "429" }) });
    await expect(recordPodcast(down, "s", script, "t")).rejects.toMatchObject({ retryable: true });
    const odd = studio({ speak: async () => ({ ok: true, value: { data: "AAAA", mimeType: "audio/ogg" }, usage: { provider: "gemini", model: "m", inTokens: 1, outTokens: 1 } }) });
    await expect(recordPodcast(odd, "s", script, "t")).rejects.toMatchObject({ retryable: false });
    expect(odd.saved.size).toBe(0);
  });
});

describe("encodeMp3", () => {
  it("takes a break now and then", async () => {
    const breather = vi.fn(async () => {});
    const mp3 = await encodeMp3({ samples: new Int16Array(24000 * 4), rate: 24000 }, breather);
    expect(breather.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(mp3.length).toBeGreaterThan(1000);
  });
});
