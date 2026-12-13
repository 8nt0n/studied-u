// Spike 3: AI plumbing from the device. Only invalid keys are used here: the point is that requestUrl reaches the
// APIs from mobile (no CORS) and returns parseable JSON error bodies. Plus pdf.js through loadPdfJs().
import { type App, loadPdfJs, requestUrl, TFile } from "obsidian";

interface Probe {
  name: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

const strictTool = {
  type: "function",
  function: {
    name: "save_stat",
    strict: true,
    description: "Save one stat",
    parameters: {
      type: "object",
      properties: { term: { type: "string" } },
      required: ["term"],
      additionalProperties: false,
    },
  },
};

const PROBES: Probe[] = [
  {
    name: "deepseek",
    url: "https://api.deepseek.com/chat/completions",
    headers: { Authorization: "Bearer sk-invalid" },
    body: { model: "deepseek-chat", messages: [{ role: "user", content: "ping" }], response_format: { type: "json_object" } },
  },
  {
    name: "deepseek-beta-strict",
    url: "https://api.deepseek.com/beta/chat/completions",
    headers: { Authorization: "Bearer sk-invalid" },
    body: { model: "deepseek-chat", messages: [{ role: "user", content: "ping" }], tools: [strictTool] },
  },
  {
    name: "gemini",
    url: "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent",
    headers: { "x-goog-api-key": "invalid-key" },
    body: {
      contents: [{ parts: [{ text: "ping" }] }],
      generationConfig: { responseMimeType: "application/json" },
    },
  },
];

async function probe(p: Probe) {
  const t0 = performance.now();
  try {
    const res = await requestUrl({
      url: p.url,
      method: "POST",
      contentType: "application/json",
      headers: p.headers,
      body: JSON.stringify(p.body),
      throw: false,
    });
    let json: unknown = null;
    try {
      json = res.json;
    } catch {
      json = null;
    }
    return {
      name: p.name,
      ms: Math.round(performance.now() - t0),
      status: res.status,
      contentType: res.headers["content-type"] ?? res.headers["Content-Type"],
      jsonParsed: json !== null && typeof json === "object",
      body: res.text.slice(0, 300),
    };
  } catch (e) {
    return { name: p.name, ms: Math.round(performance.now() - t0), error: String(e) };
  }
}

/** The few pdf.js calls this spike makes (loadPdfJs() comes untyped). */
interface PdfJs {
  version: string;
  getDocument(src: { data: Uint8Array }): { promise: Promise<PdfDocument> };
}
interface PdfDocument {
  numPages: number;
  getPage(n: number): Promise<PdfPage>;
  destroy?: () => Promise<void>;
}
interface PdfPage {
  getViewport(o: { scale: number }): { width: number; height: number };
  render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void> };
}

async function renderPdf(app: App, path?: string) {
  const file = path
    ? app.vault.getAbstractFileByPath(path)
    : app.vault.getFiles().find((f) => f.extension === "pdf");
  if (!(file instanceof TFile)) return { error: "no PDF in the vault" };
  const t0 = performance.now();
  const pdfjs = (await loadPdfJs()) as PdfJs;
  const tLoad = performance.now();
  const data = await app.vault.readBinary(file);
  const pdfBytes = data.byteLength; // pdf.js transfers (detaches) the buffer to its worker
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise;
  const page = await doc.getPage(1);
  const viewport = page.getViewport({ scale: 1.5 });
  const canvas = createEl("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) return { error: "no 2d context" };
  await page.render({ canvasContext: ctx, viewport }).promise;
  const dataUrl = canvas.toDataURL("image/png");
  const tEnd = performance.now();
  await doc.destroy?.();
  return {
    file: file.path,
    pdfBytes,
    pages: doc.numPages,
    pdfjsVersion: pdfjs.version,
    png: `${canvas.width}x${canvas.height}`,
    dataUrlChars: dataUrl.length,
    dataUrlPrefix: dataUrl.slice(0, 22),
    loadPdfJsMs: Math.round(tLoad - t0),
    renderMs: Math.round(tEnd - tLoad),
  };
}

export async function runAiSpike(app: App) {
  const network = [];
  for (const p of PROBES) network.push(await probe(p));
  let pdf: unknown;
  try {
    pdf = await renderPdf(app);
  } catch (e) {
    pdf = { error: String(e) };
  }
  return { network, pdf };
}
