/**
 * Dev AI proxy (scripts/ai-proxy.mjs): lets the emulator use real AI while the key stays on the PC. Only active with
 * devMode on AND a loopback URL, checked on every read, so turning devMode off ends it at once and no setting can send
 * requests to another machine. While active the SecretStore answers with a placeholder, real keys are never sent.
 */
import type { SecretId, SecretStore } from "../secrets";

export const DEV_PROXY_PLACEHOLDER = "dev-proxy-placeholder";

const LOOPBACK = new Set(["127.0.0.1", "localhost"]);

export function activeProxyUrl(s: { devMode: boolean; aiProxyUrl?: string }): string | null {
  if (!s.devMode || !s.aiProxyUrl?.trim()) return null;
  try {
    const u = new URL(s.aiProxyUrl.trim());
    if (u.protocol !== "http:" || !LOOPBACK.has(u.hostname) || !u.port) return null;
    return u.origin;
  } catch {
    return null;
  }
}

export function proxyBaseUrls(url: string): { deepseek: string; gemini: string } {
  return { deepseek: `${url}/deepseek`, gemini: `${url}/gemini/v1beta` };
}

/** Keys count as present while the proxy is active; `set` always reaches the real store. */
export function withDevProxy(store: SecretStore, proxyUrl: () => string | null): SecretStore {
  return {
    get: (id: SecretId) => (proxyUrl() ? DEV_PROXY_PLACEHOLDER : store.get(id)),
    set: (id: SecretId, value: string) => store.set(id, value),
  };
}
