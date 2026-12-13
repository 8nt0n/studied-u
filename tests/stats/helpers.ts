import type { AIRouter, RoutedResult } from "../../src/core/ai/router";
import type { GenerateJSONRequest } from "../../src/core/ai/types";

export type FakeAnswer = unknown | ((req: GenerateJSONRequest & { job: string }) => unknown) | { fail: "http" | "declined"; detail?: string; skipped?: boolean };

/** A router stand-in: answers per job from a script (consumed in order); records every request. */
export function fakeRouter(script: Record<string, FakeAnswer[]>, provider: "gemini" | "deepseek" = "gemini") {
  const calls: (Omit<GenerateJSONRequest, "thinking"> & { job: string })[] = [];
  const router: Pick<AIRouter, "generateJSON"> = {
    async generateJSON<T>(job: string, req: Omit<GenerateJSONRequest, "thinking">): Promise<RoutedResult<T>> {
      calls.push({ ...req, job });
      const q = script[job] ?? [];
      if (!q.length) throw new Error(`unexpected ${job} call`);
      let a = q.shift();
      if (typeof a === "function") a = (a as (r: unknown) => unknown)({ ...req, job });
      const base = { trigger: null, usages: [], costUsd: 0 };
      if (a && typeof a === "object" && "fail" in a) {
        const f = a as { fail: "http" | "declined"; detail?: string; skipped?: boolean };
        return { ok: false, reason: f.fail, detail: f.detail ?? "boom", provider: null, attempts: [{ provider: "gemini", outcome: f.skipped ? "skipped" : f.fail }], ...base } as RoutedResult<T>;
      }
      return { ok: true, value: a as T, usage: { provider, model: "fake", inTokens: 1, outTokens: 1 }, provider, attempts: [{ provider, outcome: "ok" }], ...base };
    },
  } as Pick<AIRouter, "generateJSON">;
  return { router, calls };
}
