import { describe, expect, it } from "vitest";
import { activeProxyUrl, DEV_PROXY_PLACEHOLDER, proxyBaseUrls, withDevProxy } from "../../src/core/ai/dev-proxy";
import { MemorySecretStore, SECRET_IDS } from "../../src/core/secrets";
import { createAiLayer } from "../../src/ai/create";
import { defaultSharedSettings } from "../../src/core/model/settings";
import type { HttpRequest } from "../../src/core/ai/transport";

describe("dev AI proxy", () => {
  it("is off without devMode, whatever the URL says", () => {
    expect(activeProxyUrl({ devMode: false, aiProxyUrl: "http://127.0.0.1:8787" })).toBeNull();
    expect(activeProxyUrl({ devMode: true, aiProxyUrl: "" })).toBeNull();
    expect(activeProxyUrl({ devMode: true })).toBeNull();
  });

  it("accepts loopback http with a port only", () => {
    expect(activeProxyUrl({ devMode: true, aiProxyUrl: " http://127.0.0.1:8787/ " })).toBe("http://127.0.0.1:8787");
    expect(activeProxyUrl({ devMode: true, aiProxyUrl: "http://localhost:9000" })).toBe("http://localhost:9000");
    for (const bad of ["http://192.168.1.5:8787", "https://127.0.0.1:8787", "http://127.0.0.1", "http://evil.example:8787", "http://127.0.0.1.evil.example:80", "nonsense"])
      expect(activeProxyUrl({ devMode: true, aiProxyUrl: bad })).toBeNull();
  });

  it("answers with a placeholder while active and never hands out the real key", () => {
    const inner = new MemorySecretStore();
    inner.set(SECRET_IDS.deepseek, "real");
    const s = { devMode: true, aiProxyUrl: "http://127.0.0.1:8787" };
    const store = withDevProxy(inner, () => activeProxyUrl(s));
    expect(store.get(SECRET_IDS.deepseek)).toBe(DEV_PROXY_PLACEHOLDER);
    expect(store.get(SECRET_IDS.gemini)).toBe(DEV_PROXY_PLACEHOLDER);
    s.devMode = false;
    expect(store.get(SECRET_IDS.deepseek)).toBe("real");
    expect(store.get(SECRET_IDS.gemini)).toBeNull();
    store.set(SECRET_IDS.gemini, "typed");
    expect(inner.get(SECRET_IDS.gemini)).toBe("typed");
  });

  it("points both providers at the proxy per request", async () => {
    const shared = defaultSharedSettings();
    const urls: string[] = [];
    let proxy: string | null = "http://127.0.0.1:8787";
    const ai = createAiLayer({
      transport: async (r: HttpRequest) => {
        urls.push(r.url);
        return { status: 500, text: "{}" };
      },
      keys: { deepseek: () => "k", gemini: () => "k" },
      settings: () => ({ triggerWords: [], ai: shared.ai }),
      baseUrls: () => (proxy ? proxyBaseUrls(proxy) : null),
    });
    await ai.router.generateJSON("smoke", { system: "s", prompt: "p", schema: { type: "object" } });
    expect(urls[0]).toBe("http://127.0.0.1:8787/deepseek/beta/chat/completions");
    expect(urls[1]).toMatch(/^http:\/\/127\.0\.0\.1:8787\/gemini\/v1beta\/models\/.+:generateContent$/);
    proxy = null;
    urls.length = 0;
    await ai.router.generateJSON("smoke", { system: "s", prompt: "p", schema: { type: "object" } });
    expect(urls[0]).toBe("https://api.deepseek.com/beta/chat/completions");
  });
});
