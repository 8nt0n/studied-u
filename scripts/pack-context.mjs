#!/usr/bin/env node
// What Claude reads before making a quiz pack (plan §15.7): an exam's (or subject's) stats with mastery, level,
// their notes and the tasks that exist already. Read-only.
// Usage: node scripts/pack-context.mjs <vault> <event name | subject id> [--filter text] [--tasks] [--json] [--data Studied.u]
//   event name = the file name in <data>/Events without ".md", e.g. "2026-12-03 Bio Klausur"
//   --filter   only stats whose note path contains the text, or whose Lernbereich id it is
//   --tasks    also list the existing tasks of these stats (to avoid repeats)
import { runEntry, takeOptions } from "./lib/run-entry.mjs";

const args = process.argv.slice(2);
const { data = "Studied.u", filter, tasks = false, json = false } = takeOptions(args, ["data", "filter"], ["tasks", "json"]);
const [vault, target] = args;
if (!vault || !target) {
  console.error("usage: node scripts/pack-context.mjs <vault> <event name | subject id> [--filter text] [--tasks] [--json] [--data Studied.u]");
  process.exit(2);
}
const res = await runEntry("scripts/pack-context-entry.ts", { vault, dataFolder: data, target, filter, tasks, json });
console.log(res.text);
process.exitCode = res.ok ? 0 : 1;
