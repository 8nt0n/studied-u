/** The words of a spoken turn, as subtitles show them and the timing counts them (punctuation stays on its word). */
export function spokenWords(text: string): string[] {
  return text.trim().split(/\s+/).filter(Boolean);
}
