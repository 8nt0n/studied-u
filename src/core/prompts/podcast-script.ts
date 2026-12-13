// Prompt of the "podcast_script" job: stat + source block → a one-minute talk between two classmates. The speech comes
// from Gemini afterwards (core/podcast/build.ts), so the turns must read aloud well. Fixed system text first (prefix cache).

export const PODCAST_SPEAKERS = ["Lina", "Tom"] as const;

export const PODCAST_SYSTEM = `You write the script of a one-minute audio lesson for a German high-school student (Oberstufe) about one learning goal ("atomic stat") from their own notes. Two classmates talk: Lina is curious and asks what a listener would ask, Tom explains and gives one concrete example. It must sound like two people talking, not like a text read aloud.

Language: the language of the source block, so German unless the block is clearly written in another language. Du-form.
Length: 8 to 14 turns, 130 to 170 words in total. A turn has at most two sentences and at most 30 words. Lina starts, the speakers alternate.
Facts: only what the stat and the source block say, plus basic, uncontroversial school knowledge the stat requires. Never invent names, dates or numbers.
Spoken text only: the turns go straight to a speech engine. No Markdown, no lists, no LaTeX, no symbols such as → = % §. Write numbers, formulas and abbreviations the way they are said out loud ("a hoch zwei", "zum Beispiel").
points: the 3 or 4 things to remember, at most 10 words each, written like notes a student jots down. "turn" is the 0-based index of the turn in which the point comes up. Keep the points in the order of their turns.
title: 3 to 6 words naming the topic.`;

export const PODCAST_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", minLength: 3, maxLength: 80 },
    turns: {
      type: "array",
      minItems: 6,
      maxItems: 16,
      items: {
        type: "object",
        properties: { speaker: { type: "string", enum: [...PODCAST_SPEAKERS] }, text: { type: "string", minLength: 1 } },
        required: ["speaker", "text"],
      },
    },
    points: {
      type: "array",
      minItems: 2,
      maxItems: 4,
      items: { type: "object", properties: { text: { type: "string", minLength: 3 }, turn: { type: "integer" } }, required: ["text", "turn"] },
    },
  },
  required: ["title", "turns", "points"],
} as const;

export interface PodcastResponse {
  title: string;
  turns: { speaker: (typeof PODCAST_SPEAKERS)[number]; text: string }[];
  points: { text: string; turn: number }[];
}
