// fetch-based transport for the Node scripts (eval runs, smoke tests). The plugin itself uses requestUrl
// (src/obsidian/ai-transport.ts): fetch hits CORS in Obsidian, and the community review asks for requestUrl.
import { TimeoutError, type Transport } from "../src/core/ai/transport";

export const fetchTransport: Transport = async (req) => {
  const ctrl = new AbortController();
  const timer = req.timeoutMs ? setTimeout(() => ctrl.abort(), req.timeoutMs) : null;
  try {
    const res = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body, signal: ctrl.signal });
    return { status: res.status, text: await res.text() };
  } catch (e) {
    if (ctrl.signal.aborted) throw new TimeoutError(req.timeoutMs ?? 0);
    throw e;
  } finally {
    if (timer) clearTimeout(timer);
  }
};
