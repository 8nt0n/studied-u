// Bundled by scripts/pack-check.mjs: checks quiz packs on the PC with the plugin's own code (core/packs), before
// they go into the vault, plus what only matters while making one (types, levels, exam scope coverage).

import "./node-window";
import path from "node:path";
import { parseEventNote } from "../src/core/events/notes";
import { PACKS_DIR, scanPacks, type PackScanHost, type ParsedPack } from "../src/core/packs";
import { STATS_PATH, STATS_SPEC } from "../src/core/stats/store";
import { decodeVersioned } from "../src/core/storage/json";
import { FolderStorage } from "./lib/folder-storage";

export interface CheckInput {
  /** Vault root. */
  vault: string;
  /** Data folder inside the vault ("Studied.u"). */
  dataFolder: string;
  /** Pack folder names to show (empty = all). */
  only: string[];
}

export interface CheckOutput {
  ok: boolean;
  text: string;
}

export async function run(input: CheckInput): Promise<CheckOutput> {
  const root = path.join(input.vault, input.dataFolder);
  const storage = new FolderStorage(root);
  if (!(await storage.exists(STATS_PATH))) return { ok: false, text: `no ${STATS_PATH} in ${root}: wrong vault or data folder (--data)?` };
  const stats = decodeVersioned(await storage.readText(STATS_PATH), STATS_SPEC, STATS_PATH).data.stats;
  const statSubject = new Map(stats.map((s) => [s.id, s.subject]));
  const statText = new Map(stats.map((s) => [s.id, s.text]));
  const subjects = new Set(stats.map((s) => s.subject).filter((s): s is string => !!s));
  const eventFiles = (await storage.list("Events")).files.filter((f) => f.endsWith(".md"));
  const events = new Map<string, ReturnType<typeof parseEventNote>>();
  for (const f of eventFiles) events.set(f.split("/").pop()!.replace(/\.md$/i, ""), parseEventNote(f, await storage.readText(f)));
  const host: PackScanHost = {
    storage,
    size: (p) => storage.size(p),
    context: { dataFolder: input.dataFolder, stats: statSubject, subjects, events: new Set(events.keys()) },
  };
  const packs = (await scanPacks(host)).filter((p) => !input.only.length || input.only.some((o) => p.report.folder === `${PACKS_DIR}/${o}` || p.report.folder === o));
  const out: string[] = [];
  let ok = true;
  if (!packs.length) out.push(`no packs found in ${path.join(root, PACKS_DIR)}${input.only.length ? ` matching ${input.only.join(", ")}` : ""}`);
  for (const p of packs) {
    ok &&= !p.report.problems.length;
    out.push(...describe(p, events.get(p.report.examId ?? "")?.scope ?? null, statText));
  }
  return { ok, text: out.join("\n") };
}

function describe(p: ParsedPack, scope: readonly string[] | null, statText: ReadonlyMap<string, string>): string[] {
  const r = p.report;
  const lines = [``, `== ${r.folder}`, `   ${r.title} · ${r.subject ?? "?"} · ${r.examId ? `exam ${r.examId}` : "no exam"} · ${r.valid}/${r.entries} tasks OK${r.broken ? " · BROKEN" : ""}`];
  const count = (key: (t: ParsedPack["tasks"][number]) => string) => {
    const m = new Map<string, number>();
    for (const t of p.tasks) m.set(key(t), (m.get(key(t)) ?? 0) + 1);
    return [...m].sort().map(([k, n]) => `${k} ${n}`).join(", ");
  };
  if (p.tasks.length) {
    lines.push(`   types: ${count((t) => t.type)}`);
    lines.push(`   levels: ${count((t) => `L${t.level}`)} · about ${Math.round(p.tasks.reduce((a, t) => a + t.estSeconds, 0) / 60)} min`);
  }
  if (scope) {
    const covered = new Set(p.tasks.flatMap((t) => t.statIds));
    const missing = scope.filter((id) => !covered.has(id));
    lines.push(`   exam scope: ${scope.length - missing.length}/${scope.length} stats covered`);
    for (const id of missing.slice(0, 30)) lines.push(`     not covered: ${id} ${statText.get(id)?.slice(0, 80) ?? "(deleted stat)"}`);
    if (missing.length > 30) lines.push(`     … ${missing.length - 30} more`);
  }
  for (const m of r.problems) lines.push(`   PROBLEM ${m}`);
  for (const m of r.warnings) lines.push(`   warning ${m}`);
  return lines;
}
