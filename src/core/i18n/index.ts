// Translations. The English text is the key: tr("Save") looks it up in the current language's dictionary
// (de.json, es.json, …) and falls back to English. tests/core/i18n.test.ts checks that every language has every
// text used in src. Core: no obsidian, svelte or Node imports.

import de from "./de.json";
import es from "./es.json";
import fr from "./fr.json";
import it from "./it.json";
import zh from "./zh.json";

export const LANGS = ["en", "de", "es", "fr", "it", "zh"] as const;
export type Lang = (typeof LANGS)[number];
/** The language setting: a language, or "auto" for Obsidian's. */
export type LangSetting = Lang | "auto";

/** Native name (language menu), English name (AI prompts), locale (dates and numbers). */
export const LANG_INFO: Readonly<Record<Lang, { native: string; english: string; locale: string }>> = {
  en: { native: "English", english: "English", locale: "en-GB" },
  de: { native: "Deutsch", english: "German", locale: "de-DE" },
  es: { native: "Español", english: "Spanish", locale: "es-ES" },
  fr: { native: "Français", english: "French", locale: "fr-FR" },
  it: { native: "Italiano", english: "Italian", locale: "it-IT" },
  zh: { native: "简体中文", english: "Simplified Chinese", locale: "zh-CN" },
};

export type Dict = Readonly<Record<string, string>>;
export const DICTS: Readonly<Record<Exclude<Lang, "en">, Dict>> = { de, es, fr, it, zh };

let current: Lang = "en";
const plurals = new Map<Lang, Intl.PluralRules>();

export function isLang(x: unknown): x is Lang {
  return typeof x === "string" && (LANGS as readonly string[]).includes(x);
}

/** The language for a setting: the chosen one, or for "auto" Obsidian's language if Studied.u has it, else English. */
export function resolveLang(setting: string | undefined, appLanguage: string | undefined): Lang {
  if (isLang(setting)) return setting;
  const base = (appLanguage ?? "").toLowerCase().split(/[-_]/)[0];
  return isLang(base) ? base : "en";
}

export function isLangSetting(x: unknown): x is LangSetting {
  return x === "auto" || isLang(x);
}

export function setLang(lang: Lang): void {
  current = lang;
}

export function getLang(): Lang {
  return current;
}

export function locale(lang: Lang = current): string {
  return LANG_INFO[lang].locale;
}

export type Params = Readonly<Record<string, string | number | null | undefined>>;

/**
 * `text` in the current language. `{name}` placeholders take `params`. A text with "|" has plural forms
 * ("{n} task|{n} tasks"); `params.n` picks one by the language's plural rules (one form only in Chinese).
 */
export function tr(text: string, params?: Params): string {
  const dict = current === "en" ? undefined : DICTS[current];
  let s = dict?.[text] ?? text;
  if (params && typeof params.n === "number" && s.includes("|")) s = pluralForm(s, params.n);
  return params ? interpolate(s, params) : s;
}

/** Marks a text as a key for tr() without translating it yet: for constants built when the plugin loads. */
export function trk(text: string): string {
  return text;
}

function pluralForm(s: string, n: number): string {
  const forms = s.split("|");
  let rules = plurals.get(current);
  if (!rules) {
    rules = new Intl.PluralRules(locale());
    plurals.set(current, rules);
  }
  return rules.select(n) === "one" ? forms[0] : forms[forms.length - 1];
}

function interpolate(s: string, params: Params): string {
  return s.replace(/\{(\w+)\}/g, (m, key: string) => {
    const v = params[key];
    if (!(key in params)) return m;
    if (v === undefined || v === null) return "";
    return typeof v === "number" ? formatNumber(v) : v;
  });
}

/** A number in the current language (1,5 in German), without thousands separators (years, ids stay as they are). */
export function formatNumber(n: number, digits?: number): string {
  return new Intl.NumberFormat(locale(), {
    useGrouping: false,
    maximumFractionDigits: digits ?? 20,
    minimumFractionDigits: digits ?? 0,
  }).format(n);
}

/** A study day ("2026-12-14") or date in the current language. */
export function formatDay(day: string | Date, opts: Intl.DateTimeFormatOptions): string {
  const d = typeof day === "string" ? new Date(`${day}T00:00:00Z`) : day;
  return new Intl.DateTimeFormat(locale(), { ...opts, timeZone: typeof day === "string" ? "UTC" : opts.timeZone }).format(d);
}

/** Month name, m = 1…12. */
export function monthName(m: number, style: "long" | "short" = "long"): string {
  return new Intl.DateTimeFormat(locale(), { month: style, timeZone: "UTC" }).format(new Date(Date.UTC(2026, m - 1, 1)));
}

/** Weekday name, 0 = Sunday … 6 = Saturday. */
export function weekdayName(day: number, style: "long" | "short" = "long"): string {
  // 2026-11-01 was a Sunday.
  return new Intl.DateTimeFormat(locale(), { weekday: style, timeZone: "UTC" }).format(new Date(Date.UTC(2026, 10, 1 + day)));
}
