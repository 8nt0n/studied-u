// Spike 5: HTML tasks in a sandboxed iframe (sandbox="allow-scripts", srcdoc) inside the 1000x1000 task area,
// reporting back with postMessage. Also tries the existing Spiralmodell label quiz and how its image can load.
import { type App, arrayBufferToBase64, normalizePath, TFile } from "obsidian";

const QUIZ_DIR = "Fächer/👨‍💻 Informatik Systeme LK/quizzes/Spiralmodell";
const OVERLAY_ID = "su-spike-task-overlay";

interface SuMessage {
  type: string;
  [key: string]: unknown;
}

const BASIC_TASK = `<!doctype html><meta charset="utf-8"><body style="font:32px sans-serif;margin:40px">
<p>Sandbox task</p><script>
  const r = { type: 'studiedu:result', correct: 3, total: 4, origin: String(window.origin) };
  let parentAccess; try { parentAccess = typeof parent.document; } catch (e) { parentAccess = 'blocked'; }
  r.parentAccess = parentAccess;
  try { localStorage.length; r.localStorage = 'ok'; } catch (e) { r.localStorage = 'blocked'; }
  parent.postMessage(r, '*');
</script>`;

/** Bridge injected into an existing quiz: reports the image state and the score as studiedu messages. */
const BRIDGE = `<script>
(function () {
  function score() {
    var s = document.getElementById('score'), t = document.getElementById('total');
    parent.postMessage({ type: 'studiedu:result', correct: s ? Number(s.textContent) : null,
      total: t ? Number(t.textContent) : null }, '*');
  }
  window.addEventListener('load', function () {
    setTimeout(function () {
      var img = document.querySelector('img');
      parent.postMessage({ type: 'studiedu:probe', baseURI: document.baseURI.slice(0, 80),
        img: img ? { complete: img.complete, naturalWidth: img.naturalWidth, src: img.currentSrc.slice(0, 80) } : null }, '*');
      score();
      var s = document.getElementById('score');
      if (s) new MutationObserver(score).observe(s, { childList: true, characterData: true, subtree: true });
    }, 800);
  });
})();
</script>`;

function stageOverlay(): HTMLElement {
  document.getElementById(OVERLAY_ID)?.remove();
  const stage = document.querySelector<HTMLElement>("[data-su-stage]");
  if (!stage) throw new Error("Studied.u view is not open (no [data-su-stage])");
  const box = createDiv();
  box.id = OVERLAY_ID;
  // Same place as the session task square (TaskPanel: left 875, top 32, 1000x1000 canvas px).
  box.setAttr("style", "position:absolute;left:875px;top:32px;width:1000px;height:1000px;z-index:50;background:#fff;border-radius:24px;overflow:hidden");
  stage.appendChild(box);
  return box;
}

async function runInSandbox(box: HTMLElement, srcdoc: string, waitMs = 4000) {
  box.empty();
  const iframe = createEl("iframe");
  iframe.setAttribute("sandbox", "allow-scripts");
  iframe.setAttr("style", "width:1000px;height:1000px;border:0;display:block");
  const messages: SuMessage[] = [];
  const onMessage = (e: MessageEvent) => {
    if (e.source !== iframe.contentWindow) return;
    const data = e.data as SuMessage;
    if (data && typeof data.type === "string" && data.type.startsWith("studiedu:")) messages.push({ ...data, eventOrigin: e.origin });
  };
  window.addEventListener("message", onMessage);
  const t0 = performance.now();
  iframe.srcdoc = srcdoc;
  box.appendChild(iframe);
  const deadline = t0 + waitMs;
  while (performance.now() < deadline && !(messages.some((m) => m.type === "studiedu:result") && (messages.some((m) => m.type === "studiedu:probe") || !srcdoc.includes("studiedu:probe")))) {
    await new Promise((r) => window.setTimeout(r, 50));
  }
  window.removeEventListener("message", onMessage);
  return { ms: Math.round(performance.now() - t0), messages };
}

function withBridge(html: string, head = ""): string {
  const withHead = head ? html.replace(/<head[^>]*>/i, (m) => `${m}${head}`) : html;
  return withHead.includes("</body>") ? withHead.replace("</body>", `${BRIDGE}</body>`) : withHead + BRIDGE;
}

export async function runHtmlTaskSpike(app: App) {
  const box = stageOverlay();
  const basic = await runInSandbox(box, BASIC_TASK);

  const htmlFile = app.vault.getAbstractFileByPath(normalizePath(`${QUIZ_DIR}/index.html`));
  const pngFile = app.vault.getAbstractFileByPath(normalizePath(`${QUIZ_DIR}/main.png`));
  if (!(htmlFile instanceof TFile) || !(pngFile instanceof TFile)) return { basic, quiz: "quiz files missing in this vault" };
  const html = await app.vault.read(htmlFile);
  const pngUrl = app.vault.getResourcePath(pngFile);
  const baseHref = pngUrl.replace(/main\.png(\?.*)?$/, "");

  const plain = await runInSandbox(box, withBridge(html));
  const base = await runInSandbox(box, withBridge(html, `<base href="${baseHref}">`));
  const dataUrl = `data:image/png;base64,${arrayBufferToBase64(await app.vault.readBinary(pngFile))}`;
  const inlined = await runInSandbox(box, withBridge(html.split('src="main.png"').join(`src="${dataUrl}"`)));
  // The last variant stays on screen for a look; window.__suSpike.clearOverlay() removes it.
  return {
    basic,
    quiz: { pngResourceUrl: pngUrl.slice(0, 90), plain, base, inlined: { ...inlined, srcdocChars: dataUrl.length + html.length } },
    overlayRect: rectJson(box.getBoundingClientRect()),
  };
}

function rectJson(r: DOMRect) {
  return { x: r.x, y: r.y, width: r.width, height: r.height, top: r.top, right: r.right, bottom: r.bottom, left: r.left };
}

export function clearTaskOverlay(): void {
  document.getElementById(OVERLAY_ID)?.remove();
}
