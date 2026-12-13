// Files a quiz uses (plan §15.5): the CSP allows images, fonts and audio only as data: URLs, so the renderer inlines
// every file the quiz names relative to its own folder ("zelle.webp", "img/achse.png"), wherever it is named: src
// and href attributes, CSS url(), and strings in the quiz's JSON block or script. Only names that are real files get
// replaced (the caller decides that), so other text that happens to end in .png stays as it is.

export const ASSET_MIME: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  wav: "audio/wav",
  m4a: "audio/mp4",
};

const EXT = Object.keys(ASSET_MIME).join("|");
/** A quoted relative name: "zelle.webp", 'img/a b.png'. */
const QUOTED_RE = new RegExp(`(["'])([^"'<>\\n\\r]{1,300}?\\.(?:${EXT}))\\1`, "gi");
/** An unquoted CSS url(zelle.webp). */
const URL_RE = new RegExp(`url\\(\\s*([^"'()\\s]{1,300}?\\.(?:${EXT}))\\s*\\)`, "gi");
const ABSOLUTE_RE = /^(?:[a-z][a-z0-9+.-]*:|\/|#)/i;

export function assetMime(path: string): string | null {
  const ext = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase();
  return (ext && ASSET_MIME[ext]) || null;
}

const decode = (ref: string): string => {
  try {
    return decodeURIComponent(ref);
  } catch {
    return ref;
  }
};

/** The relative file names a quiz uses, as written (unique, in order). */
export function assetRefs(html: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(QUOTED_RE)) if (!ABSOLUTE_RE.test(m[2]!.trim())) out.add(m[2]!);
  for (const m of html.matchAll(URL_RE)) if (!ABSOLUTE_RE.test(m[1]!)) out.add(m[1]!);
  return [...out];
}

/**
 * `ref` relative to the folder `dir` ("" = root; "Studied.u/packs/x"), with ./ and ../ resolved and %20 decoded.
 * null when it climbs above `root` (default: the vault root), e.g. out of the pack folder.
 */
export function resolveAsset(dir: string, ref: string, root = ""): string | null {
  const parts = dir.split("/").filter(Boolean);
  const floor = root.split("/").filter(Boolean).length;
  for (const p of decode(ref.trim()).split("/")) {
    if (!p || p === ".") continue;
    if (p === "..") {
      if (parts.length <= floor) return null;
      parts.pop();
    } else parts.push(p);
  }
  const path = parts.join("/");
  return root && !(path + "/").startsWith(root.replace(/\/*$/, "/")) ? null : path;
}

/** Replaces every use of a name in `urls` (as written in the quiz) with its data: URL. */
export function inlineAssets(html: string, urls: ReadonlyMap<string, string>): string {
  if (!urls.size) return html;
  return html
    .replace(QUOTED_RE, (m, q: string, ref: string) => (urls.has(ref) ? `${q}${urls.get(ref)}${q}` : m))
    .replace(URL_RE, (m, ref: string) => (urls.has(ref) ? `url("${urls.get(ref)}")` : m));
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Base64 without Node's Buffer (plugin runtime). */
export function bytesToBase64(bytes: Uint8Array): string {
  const out: string[] = [];
  let chunk = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = i + 1 < bytes.length ? bytes[i + 1]! : -1;
    const c = i + 2 < bytes.length ? bytes[i + 2]! : -1;
    const n = (a << 16) | ((b < 0 ? 0 : b) << 8) | (c < 0 ? 0 : c);
    chunk += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (b < 0 ? "=" : B64[(n >> 6) & 63]!) + (c < 0 ? "=" : B64[n & 63]!);
    if (chunk.length >= 8192) {
      out.push(chunk);
      chunk = "";
    }
  }
  out.push(chunk);
  return out.join("");
}

export function dataUrl(path: string, bytes: Uint8Array): string {
  return `data:${assetMime(path) ?? "application/octet-stream"};base64,${bytesToBase64(bytes)}`;
}

/**
 * Inlines the files of a quiz at `file` (vault path): `read` returns a file's bytes or null when it is missing.
 * Missing files stay as written (the CSP then blocks them, which the PC check reports).
 */
export async function inlineQuizFiles(html: string, file: string, read: (path: string) => Promise<Uint8Array | null>): Promise<string> {
  const dir = file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : "";
  const urls = new Map<string, string>();
  for (const ref of assetRefs(html)) {
    const path = resolveAsset(dir, ref);
    if (!path || !assetMime(path)) continue;
    const bytes = await read(path);
    if (bytes) urls.set(ref, dataUrl(path, bytes));
  }
  return inlineAssets(html, urls);
}
