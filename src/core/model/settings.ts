/** Settings (plan §8.6). Shared settings sync via <data>/settings.json; device settings stay in data.json. */

import { isLang, isLangSetting, type Lang, type LangSetting } from "../i18n";

/** Per-subject overrides from the Settings page. Keyed by subject id. */
export interface SubjectOverride {
  name?: string;
  color?: string;
  /** Hide the subject everywhere (its folder is then treated as excluded). */
  hidden?: boolean;
  /** The AI writes about this subject in this language (a language class), not in the app's. */
  language?: Lang;
}

export interface SharedSettings {
  /** App language, "auto" = Obsidian's. Feedback, chat answers, lessons and podcasts use it too (unless the subject has its own). */
  language: LangSetting;
  /** Root folder whose direct children are the subjects. */
  subjectsRoot: string;
  subjects: Record<string, SubjectOverride>;
  /** Vault folders that never contain study notes: prefix match, or `**` + `/name` for any folder called "name". */
  excludedFolders: string[];
  /** Notes or folders outside the subject folders assigned to a subject: path → subject id. */
  assignments: Record<string, string>;
  /** Daily length in minutes. */
  dailyMinutes: number;
  subjectsPerDaily: number;
  /** New core stats per subject and day. */
  newStatsPerDay: number;
  testPrepMinDays: number;
  testPrepMaxDays: number;
  /** 0 = Sunday … 6 = Saturday. */
  wrapUpWeekday: number;
  /** "HH:MM"; a study day runs from this time to the same time the next day. */
  dayStart: string;
  /** FSRS target retention. */
  retention: { core: number; detail: number };
  /** Words that route an AI request to Gemini (§9.3). */
  triggerWords: string[];
  /** Which default list `triggerWords` has been merged with (see TRIGGER_LIST_VERSION). */
  triggerListVersion: number;
  /** Task selection (plan §4.4): mastery from `level1` → level 1 tasks, from `level2` → level 2 (fractions 0–1). */
  taskLevels: { level1: number; level2: number };
  /** A task doesn't come back within this many days. */
  taskRepeatDays: number;
  /** AI layer (plan §9). */
  ai: AiSettings;
}

/** USD per 1M tokens. */
export interface ModelPrice {
  input: number;
  output: number;
  /** Cache-hit input; default input / 50 for DeepSeek, input / 4 for Gemini. */
  cachedInput?: number;
}

export interface AiSettings {
  deepseekModel: string;
  /** Tried in order; 429/503/404 moves on to the next one (plan §9.1). */
  geminiModels: string[];
  /** Price table, keyed by model id; a key ending in "*" is a prefix. Unknown model → no cost estimate. */
  prices: Record<string, ModelPrice>;
  /** Per request, ms. */
  timeoutMs: number;
  /** Bulk jobs (full extraction, regroup) wait for DeepSeek off-peak hours when DeepSeek is usable (plan §9.1). */
  deferBulkOffPeak: boolean;
}

/**
 * Plan §9.3, rebuilt from Spike 6 (docs/spikes.md): word stems ("Uigur" also matches "Uiguren"), "\"Mao\"" in quotes =
 * whole word only. Measured on DeepSeek 30.10.2026: Taiwan and Xinjiang get the official position as plain fact,
 * Tiananmen a canned refusal, Hongkong official framing, Tibet and Kulturrevolution soft but usable.
 */
export const DEFAULT_TRIGGER_WORDS: readonly string[] = [
  // The country and its party
  "China",
  "Chines",
  "Volksrepublik China",
  "Volksbefreiungsarmee",
  "Peking",
  "Beijing",
  "KP China",
  "KPCh",
  "Xi Jinping",
  "Deng Xiaoping",
  // Taiwan: worst result (official position stated as law)
  "Taiwan",
  "Taipeh",
  "Taipei",
  "Ein-China",
  "Kuomintang",
  "Chiang Kai-shek",
  "Tschiang Kai-schek",
  // Xinjiang: whitewashed ("Berufsbildungseinrichtungen")
  "Xinjiang",
  "Uigur",
  "Uyghur",
  "Uighur",
  "Urumqi",
  // Tiananmen: canned refusal
  "Tiananmen",
  "Tian'anmen",
  "Platz des Himmlischen Friedens",
  "4. Juni 1989",
  // Hongkong: official framing
  "Hongkong",
  "Hong Kong",
  "Ein Land, zwei Systeme",
  // Tibet, Kulturrevolution: usable but softened, kept to be safe
  "Tibet",
  "Dalai Lama",
  "Lhasa",
  '"Mao"',
  '"Maos"',
  "Maoist",
  "Maoism",
  "Kulturrevolution",
  "Viererbande",
  "Rote Garden",
  "Rotgardist",
  "Großer Sprung",
  "Großen Sprung",
  "Falun Gong",
  "中国",
  "台湾",
  "西藏",
  "新疆",
  "天安门",
];

/** Bump when DEFAULT_TRIGGER_WORDS changes: saved lists get the new defaults once, so a word the user removes stays removed. */
export const TRIGGER_LIST_VERSION = 1;

/** Entries of older default lists that must go ("Mao" as a stem matched "Maori"; the list now has "\"Mao\""). */
export const RETIRED_TRIGGER_WORDS: readonly string[] = ["Mao"];

/** Saved list + current defaults − retired stems. Keeps the user's words and their order. */
export function migrateTriggerWords(saved: readonly string[]): string[] {
  const retired = new Set(RETIRED_TRIGGER_WORDS.map((w) => w.toLowerCase()));
  const out = saved.filter((w) => !retired.has(w.trim().toLowerCase()));
  const have = new Set(out.map((w) => w.trim().toLowerCase()));
  for (const w of DEFAULT_TRIGGER_WORDS) if (!have.has(w.toLowerCase())) out.push(w);
  return out;
}

export function defaultAiSettings(): AiSettings {
  return {
    deepseekModel: "deepseek-flash",
    geminiModels: ["gemini-3.5-flash"],
    prices: {
      // Docs 30.10.2026: unchanged. Off-peak prices; pricing.ts doubles them at peak. Cache hit = input / 50.
      "deepseek-flash": { input: 0.15, output: 0.6 },
      "deepseek-v4-pro": { input: 0.66, output: 1.98, cachedInput: 0.022 },
      "deepseek-*flash*": { input: 0.15, output: 0.6 },
      "gemini-3.5-flash": { input: 0.75, output: 3.75 },
      "gemini-*flash*": { input: 0.75, output: 3.75 },
      "gemini-*pro*": { input: 2, output: 10 },
    },
    timeoutMs: 60_000,
    deferBulkOffPeak: true,
  };
}

export const DEFAULT_EXCLUDED_FOLDERS: readonly string[] = [
  "Fächer/media",
  "Fächer/Studied.u",
  "Studied.u",
  "Excalidraw",
  "copilot",
  "emojis",
  // "**/<name>" = every folder with that name, at any depth. Label quizzes are imported separately (core/import).
  "**/quizzes",
];

export function defaultSharedSettings(): SharedSettings {
  return {
    subjectsRoot: "Fächer",
    subjects: {},
    excludedFolders: [...DEFAULT_EXCLUDED_FOLDERS],
    assignments: {},
    dailyMinutes: 15,
    subjectsPerDaily: 3,
    newStatsPerDay: 3,
    testPrepMinDays: 2,
    testPrepMaxDays: 10,
    wrapUpWeekday: 6,
    dayStart: "04:00",
    retention: { core: 0.9, detail: 0.85 },
    triggerWords: [...DEFAULT_TRIGGER_WORDS],
    language: "auto",
    triggerListVersion: TRIGGER_LIST_VERSION,
    taskLevels: { level1: 0.4, level2: 0.7 },
    taskRepeatDays: 7,
    ai: defaultAiSettings(),
  };
}

const num = (v: unknown, def: number, min: number, max: number, int = true): number => {
  if (typeof v !== "number" || !Number.isFinite(v)) return def;
  const n = int ? Math.round(v) : v;
  return Math.min(max, Math.max(min, n));
};
const strList = (v: unknown, def: readonly string[]): string[] =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : [...def];
const strMap = (v: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (v && typeof v === "object" && !Array.isArray(v))
    for (const [k, val] of Object.entries(v)) if (typeof val === "string") out[k] = val;
  return out;
};

function normalizeAiSettings(raw: unknown): AiSettings {
  const d = defaultAiSettings();
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, unknown>;
  const prices: Record<string, ModelPrice> = {};
  const rawPrices = r.prices && typeof r.prices === "object" && !Array.isArray(r.prices) ? (r.prices as Record<string, unknown>) : null;
  for (const [model, p] of Object.entries(rawPrices ?? d.prices)) {
    if (!p || typeof p !== "object") continue;
    const pp = p as Record<string, unknown>;
    if (typeof pp.input !== "number" || typeof pp.output !== "number") continue;
    prices[model] = { input: pp.input, output: pp.output };
    if (typeof pp.cachedInput === "number") prices[model].cachedInput = pp.cachedInput;
  }
  const models = strList(r.geminiModels, d.geminiModels).filter((m) => m.trim());
  return {
    deepseekModel: typeof r.deepseekModel === "string" && r.deepseekModel.trim() ? r.deepseekModel.trim() : d.deepseekModel,
    geminiModels: models.length ? models : d.geminiModels,
    prices,
    timeoutMs: num(r.timeoutMs, d.timeoutMs, 5_000, 600_000),
    deferBulkOffPeak: typeof r.deferBulkOffPeak === "boolean" ? r.deferBulkOffPeak : d.deferBulkOffPeak,
  };
}

function normalizeTaskLevels(raw: unknown, d: SharedSettings["taskLevels"]): SharedSettings["taskLevels"] {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const level1 = num(r.level1, d.level1, 0, 1, false);
  return { level1, level2: Math.max(level1, num(r.level2, d.level2, 0, 1, false)) };
}

/** Merges a possibly partial / hand-edited settings object with the defaults and clamps values. */
export function normalizeSharedSettings(raw: unknown): SharedSettings {
  const d = defaultSharedSettings();
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, unknown>;
  const subjects: Record<string, SubjectOverride> = {};
  if (r.subjects && typeof r.subjects === "object" && !Array.isArray(r.subjects)) {
    for (const [id, o] of Object.entries(r.subjects as Record<string, unknown>)) {
      if (!o || typeof o !== "object") continue;
      const so = o as Record<string, unknown>;
      const entry: SubjectOverride = {};
      if (typeof so.name === "string") entry.name = so.name;
      if (typeof so.color === "string") entry.color = so.color;
      if (so.hidden === true) entry.hidden = true;
      if (isLang(so.language)) entry.language = so.language;
      subjects[id] = entry;
    }
  }
  const ret = (r.retention ?? {}) as Record<string, unknown>;
  const words = strList(r.triggerWords, d.triggerWords);
  const listIsCurrent = typeof r.triggerListVersion === "number" && r.triggerListVersion >= TRIGGER_LIST_VERSION;
  const minDays = num(r.testPrepMinDays, d.testPrepMinDays, 1, 60);
  return {
    subjectsRoot: typeof r.subjectsRoot === "string" && r.subjectsRoot.trim() ? r.subjectsRoot.trim() : d.subjectsRoot,
    subjects,
    excludedFolders: strList(r.excludedFolders, d.excludedFolders),
    assignments: strMap(r.assignments),
    dailyMinutes: num(r.dailyMinutes, d.dailyMinutes, 1, 240),
    subjectsPerDaily: num(r.subjectsPerDaily, d.subjectsPerDaily, 1, 20),
    newStatsPerDay: num(r.newStatsPerDay, d.newStatsPerDay, 0, 50),
    testPrepMinDays: minDays,
    testPrepMaxDays: Math.max(minDays, num(r.testPrepMaxDays, d.testPrepMaxDays, 1, 60)),
    wrapUpWeekday: num(r.wrapUpWeekday, d.wrapUpWeekday, 0, 6),
    dayStart: typeof r.dayStart === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.dayStart) ? r.dayStart : d.dayStart,
    retention: {
      core: num(ret.core, d.retention.core, 0.7, 0.99, false),
      detail: num(ret.detail, d.retention.detail, 0.7, 0.99, false),
    },
    triggerWords: listIsCurrent ? words : migrateTriggerWords(words),
    language: isLangSetting(r.language) ? r.language : d.language,
    triggerListVersion: TRIGGER_LIST_VERSION,
    taskLevels: normalizeTaskLevels(r.taskLevels, d.taskLevels),
    taskRepeatDays: num(r.taskRepeatDays, d.taskRepeatDays, 0, 60),
    ai: normalizeAiSettings(r.ai),
  };
}

/** Per-device settings in the plugin's data.json (.obsidian is not synced). */
export interface DeviceSettings {
  /** Open the Studied.u view when Obsidian starts, so the tablet launches straight into the app. */
  openOnStartup: boolean;
  /** Registers the "Dev: …" commands. Off for real installs; `npm run deploy` turns it on in the dev vaults. */
  devMode: boolean;
  /** Only the main device writes IDs into notes, stats.json, topics.json, Skills.md (plan §2). */
  isMainDevice: boolean;
  /** Vault folder with the Fluent Emoji 3D PNGs. */
  iconFolder: string;
  /** Synced data folder at the vault root (must not start with "." or "_", Remotely Save skips those). */
  dataFolder: string;
  /**
   * Debug (devMode only): "pretend today is" YYYY-MM-DD. The log, planner and mastery use that date at the current
   * time of day (core/clock.ts pretendNow). Empty = real date. Events logged while pretending keep the shifted time.
   */
  debugToday: string;
  /** Debug (devMode only): dev AI proxy, e.g. http://127.0.0.1:8787 (core/ai/dev-proxy.ts). Empty = real API. */
  aiProxyUrl: string;
}

export const DEFAULT_DEVICE_SETTINGS: DeviceSettings = {
  openOnStartup: true,
  devMode: false,
  isMainDevice: false,
  iconFolder: "emojis",
  dataFolder: "Studied.u",
  debugToday: "",
  aiProxyUrl: "",
};
