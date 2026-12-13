// quotes.json (plan §2, §8.1): {home: […], daily: […]}, created with a default list on first use, editable by hand.
// The quote changes once per study day and is the same on every device that has the same file.

import { diffDays } from "./clock";
import { joinPath, type StorageAdapter } from "./storage/adapter";

export interface Quote {
  text: string;
  author: string;
}

export interface QuoteFile {
  home: Quote[];
  daily: Quote[];
}

export const QUOTES_PATH = "quotes.json";

/** Ancient and public-domain sentences; the first of each list is the one in the mockups. */
export const DEFAULT_QUOTES: QuoteFile = {
  home: [
    { text: "let it offend you, that someone could be handed your days and turn them into something greater", author: "Seneca" },
    { text: "While we are postponing, life speeds by.", author: "Seneca" },
    { text: "It is not that we have a short time to live, but that we waste a lot of it.", author: "Seneca" },
    { text: "Confine yourself to the present.", author: "Marcus Aurelius" },
    { text: "Waste no more time arguing what a good man should be. Be one.", author: "Marcus Aurelius" },
    { text: "First say to yourself what you would be; then do what you have to do.", author: "Epictetus" },
    { text: "No man is free who is not master of himself.", author: "Epictetus" },
    { text: "The roots of education are bitter, but the fruit is sweet.", author: "Aristotle" },
    { text: "Dripping water hollows out stone.", author: "Ovid" },
    { text: "He who has begun is half done; dare to know.", author: "Horace" },
    { text: "Learning without thought is labour lost; thought without learning is perilous.", author: "Confucius" },
    { text: "A journey of a thousand miles begins beneath one's feet.", author: "Lao Tzu" },
    { text: "Knowing is not enough; we must apply.", author: "Goethe" },
  ],
  daily: [
    { text: "Excellence, then, is not an act, but a habit.", author: "ARISTOTLE" },
    { text: "Little by little, a little becomes a lot.", author: "PROVERB" },
    { text: "Repetition is the mother of learning.", author: "PROVERB" },
    { text: "Practice is everything.", author: "PERIANDER" },
    { text: "Drop by drop the pot is filled.", author: "BUDDHA" },
    { text: "No day without a line.", author: "PLINY THE ELDER" },
    { text: "Begin at once to live.", author: "SENECA" },
    { text: "Practise in little things; and thence proceed to greater.", author: "EPICTETUS" },
  ],
};

function quoteList(v: unknown, fallback: readonly Quote[]): Quote[] {
  if (!Array.isArray(v)) return fallback.map((q) => ({ ...q }));
  const out: Quote[] = [];
  for (const q of v) {
    if (typeof q === "string" && q.trim()) out.push({ text: q.trim(), author: "" });
    else if (q && typeof q === "object") {
      const { text, author } = q as Partial<Quote>;
      if (typeof text === "string" && text.trim()) out.push({ text: text.trim(), author: typeof author === "string" ? author.trim() : "" });
    }
  }
  return out.length ? out : fallback.map((q) => ({ ...q }));
}

/** Tolerant reader: a missing or empty list gets the defaults, broken JSON gives the defaults (the file stays). */
export function parseQuotes(text: string): QuoteFile {
  let raw: unknown = null;
  try {
    raw = JSON.parse(text) as unknown;
  } catch {
    console.warn("[studied-u] quotes.json is not valid JSON, using the default quotes");
  }
  const o = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof QuoteFile, unknown>>;
  return { home: quoteList(o.home, DEFAULT_QUOTES.home), daily: quoteList(o.daily, DEFAULT_QUOTES.daily) };
}

/** Reads quotes.json; creates it with the defaults on first use. */
export async function loadQuotes(storage: StorageAdapter): Promise<QuoteFile> {
  const path = joinPath(QUOTES_PATH);
  if (await storage.exists(path)) return parseQuotes(await storage.readText(path));
  await storage.writeText(path, `${JSON.stringify(DEFAULT_QUOTES, null, 2)}\n`);
  return structuredClone(DEFAULT_QUOTES);
}

/** The quote of a study day: walks through the list, one per day, so a quote comes back only after all the others. */
export function quoteOfDay(list: readonly Quote[], day: string): Quote {
  const n = diffDays("2000-01-01", day);
  return list[((n % list.length) + list.length) % list.length]!;
}
