import { requestUrl } from "obsidian";
import { type Transport, withTimeout } from "../core/ai/transport";

/** requestUrl transport (no CORS on mobile). `throw: false`: providers branch on the status themselves. */
export const obsidianTransport: Transport = async (req) => {
  const res = await withTimeout(
    requestUrl({ url: req.url, method: req.method, headers: req.headers, body: req.body, throw: false }),
    req.timeoutMs,
  );
  let text = "";
  try {
    text = res.text;
  } catch {
    text = "";
  }
  return { status: res.status, text };
};
