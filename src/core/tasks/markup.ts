// Inline markup in task text. Text written by the AI or imported from notes can carry HTML entities ("Chlorophyll-
// mol&uuml;kel"), simple HTML tags (<b>, <br>, <mark style=…>) and inline markdown (**bold**, *italic*, `code`). The
// task views render plain text with formulas (RichText), so all of it showed up literally.
// - decodeEntities: entities → characters (also used before comparing typed answers).
// - cleanText: entities decoded and HTML tags dropped; for AI text before it is stored (markdown stays).
// - inlineMarkup: a text → styled runs for display (no HTML is ever injected).
// Pure, unit-tested.

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", shy: "",
  auml: "ä", ouml: "ö", uuml: "ü", Auml: "Ä", Ouml: "Ö", Uuml: "Ü", szlig: "ß",
  eacute: "é", egrave: "è", ecirc: "ê", agrave: "à", aacute: "á", acirc: "â", ccedil: "ç", oacute: "ó", ntilde: "ñ",
  ndash: "–", mdash: "—", hellip: "…", laquo: "«", raquo: "»", bdquo: "„", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", sbquo: "‚",
  euro: "€", deg: "°", times: "×", divide: "÷", plusmn: "±", middot: "·", bull: "•", sect: "§", para: "¶", copy: "©", reg: "®", trade: "™",
  rarr: "→", larr: "←", harr: "↔", uarr: "↑", darr: "↓", rArr: "⇒", lArr: "⇐", hArr: "⇔",
  le: "≤", ge: "≥", ne: "≠", asymp: "≈", equiv: "≡", infin: "∞", minus: "−", prime: "′", sup1: "¹", sup2: "²", sup3: "³",
  frac12: "½", frac14: "¼", frac34: "¾", micro: "µ", permil: "‰",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", lambda: "λ", mu: "μ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Sigma: "Σ", Phi: "Φ", Omega: "Ω",
};

const ENTITY = /&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g;

function decodeOnce(s: string): string {
  return s.replace(ENTITY, (m, name: string) => {
    if (name[0] !== "#") return NAMED[name] ?? m;
    const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
  });
}

/** "Molek&uuml;l" → "Molekül"; numeric entities too; twice for "&amp;uuml;". Unknown entities stay. */
export function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  const once = decodeOnce(s);
  return once.includes("&") ? decodeOnce(once) : once;
}

/** HTML tags that turn up in task text. Only these are touched, so "x <y> z" stays as it is. */
const TAG_NAMES = "b|strong|i|em|u|s|mark|span|code|sup|sub|small|big|font|p|div";
const ANY_TAG = new RegExp(`<br\\s*/?>|</?(?:${TAG_NAMES})\\b[^<>]*>`, "gi");

/** For AI text before it is stored: entities decoded, HTML tags dropped (<br> → space), markdown kept. */
export function cleanText(s: string): string {
  const t = decodeEntities(s);
  return t.includes("<") ? t.replace(ANY_TAG, (m) => (/^<br/i.test(m) ? " " : "")).replace(/ {2,}/g, " ") : t;
}

export interface Run {
  text: string;
  strong?: true;
  em?: true;
  code?: true;
  sup?: true;
  sub?: true;
}

type Style = Omit<Run, "text">;

const SPAN = new RegExp(
  [
    "`([^`\\n]+)`", // 1 code
    "\\*\\*(?=\\S)([^\\n]*?\\S)\\*\\*", // 2 **bold**
    "__(?=\\S)([^\\n]*?\\S)__", // 3 __bold__
    // 4 *italic*: not inside a word or a product like 2*3, not "0..* bzw. *" (a space after the opening star).
    // "Not right after a letter, digit, star or backslash" is checked in parse(): iOS before 16.4 can't parse lookbehinds.
    "\\*(?=[^\\s*])([^*\\n]*?[^\\s*\\\\])\\*(?![\\p{L}\\p{N}*])",
    "<(b|strong)\\b[^<>]*>([\\s\\S]*?)</\\5\\s*>", // 5, 6
    "<(i|em)\\b[^<>]*>([\\s\\S]*?)</\\7\\s*>", // 7, 8
    "<code\\b[^<>]*>([\\s\\S]*?)</code\\s*>", // 9
    "<(sup|sub)\\b[^<>]*>([\\s\\S]*?)</\\10\\s*>", // 10, 11
    "<br\\s*/?>", // a line break in one-line text: a space
    `</?(?:${TAG_NAMES})\\b[^<>]*>`, // any other of these tags (e.g. <mark style=…>): dropped, its text stays
  ].join("|"),
  "giu",
);

/** What may not come right before an italic star (tested on the last code point before it). */
const STAR_BLOCKED = /[\p{L}\p{N}*\\]$/u;

function parse(text: string, style: Style, out: Run[]): void {
  const push = (t: string, st: Style) => {
    if (!t) return;
    const prev = out[out.length - 1];
    const same = prev && prev.strong === st.strong && prev.em === st.em && prev.code === st.code && prev.sup === st.sup && prev.sub === st.sub;
    if (same) prev.text += t;
    else out.push({ ...st, text: t });
  };
  const re = new RegExp(SPAN); // its own lastIndex: parse() recurses
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[4] !== undefined && STAR_BLOCKED.test(text.slice(Math.max(0, m.index - 2), m.index))) {
      re.lastIndex = m.index + 1; // a star inside a word or after another star: no italic here
      continue;
    }
    push(text.slice(last, m.index), style);
    last = m.index + m[0].length;
    if (m[1] !== undefined) push(m[1], { ...style, code: true });
    else if (m[2] !== undefined || m[3] !== undefined) parse(m[2] ?? m[3]!, { ...style, strong: true }, out);
    else if (m[4] !== undefined) parse(m[4], { ...style, em: true }, out);
    else if (m[6] !== undefined) parse(m[6], { ...style, strong: true }, out);
    else if (m[8] !== undefined) parse(m[8], { ...style, em: true }, out);
    else if (m[9] !== undefined) push(m[9], { ...style, code: true });
    else if (m[11] !== undefined) parse(m[11], { ...style, [m[10]!.toLowerCase() === "sup" ? "sup" : "sub"]: true }, out);
    else if (/^<br/i.test(m[0])) push(" ", style);
  }
  push(text.slice(last), style);
}

/** Plain text (no formulas) → runs: entities decoded, **bold** / *italic* / `code` / <b> <i> <sup> <sub> styled. */
export function inlineMarkup(text: string): Run[] {
  const out: Run[] = [];
  parse(decodeEntities(text), {}, out);
  return out;
}
