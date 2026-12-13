// The text a stat's tasks, explanation and podcast are written from (plan §4.3): its anchor block, plus the blocks
// right below it when the anchor block only announces them ("…diese drei Aufgaben:" followed by the list). Pure.
import type { Block } from "../scan/blocks";

/** Most characters the announced blocks may add. */
export const SOURCE_FOLLOW_MAX = 1200;

const sameSection = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((h, i) => h === b[i]);

export function statSource(blocks: readonly Block[], anchor: string): { headingPath: string[]; text: string } | null {
  const i = blocks.findIndex((b) => b.anchor === anchor);
  if (i < 0) return null;
  const b = blocks[i]!;
  let text = b.text;
  if (/:\s*$/.test(b.text)) {
    let end = b.endLine;
    let added = 0;
    let inList = false;
    for (const n of blocks.slice(i + 1)) {
      // Only what directly follows (one blank line at most) in the same section: the whole list, or one block (more
      // only while each block announces the next one, too).
      if (n.flashcard || n.startLine > end + 2 || !sameSection(n.headingPath, b.headingPath)) break;
      const item = n.kind === "listItem";
      if (inList && !item) break;
      const line = item ? `- ${n.text}` : n.text;
      if (added + line.length > SOURCE_FOLLOW_MAX) break;
      text += `\n${line}`;
      added += line.length;
      end = n.endLine;
      if (item) inList = true;
      else if (!/:\s*$/.test(n.text)) break;
    }
  }
  return { headingPath: b.headingPath, text };
}
