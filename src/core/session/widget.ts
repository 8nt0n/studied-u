// Status file for the Android home-screen widget (android-widget/ in the repo): the streak and whether the Daily is
// done, from the merged log with the same streak() as Home. One file per device, widget/<device>.json, so no two
// devices write the same file; the widget reads all of them and trusts the one with the newest finished Daily.
//
// The widget recomputes the study day itself from `lastDaily` and `dayStart`, so it shows "Daily offen" after the day
// start even if Obsidian wasn't opened: lastDaily = today → done, streak `current`; lastDaily = yesterday → open,
// streak `current`; older → open, streak 0. (`current` is the run ending at lastDaily whenever that matters.)
// Its tap link obsidian://studied-u?vault=…&open=daily leads to dailyLink(). Not `action=`: Obsidian overwrites that
// query key with the action name.

import type { DeviceLogEvent, LogEvent } from "../model/log";
import { joinPath, type StorageAdapter } from "../storage/adapter";
import { encodeVersioned } from "../storage/json";
import { dailyRun, dayRecords, streak } from "./calendar";

type AnyEvent = LogEvent | DeviceLogEvent;

export const WIDGET_DIR = "widget";
export const WIDGET_SCHEMA_VERSION = 1;
/** obsidian://<action> of the widget's tap link (registered by the plugin). */
export const WIDGET_LINK_ACTION = "studied-u";

export interface WidgetStatus {
  /** Finished Dailys in a row up to `day`, or up to the day before while `day`'s is open (Home's streak). */
  current: number;
  best: number;
  /** `day`'s Daily is finished. */
  todayDone: boolean;
  /** Study day this was computed for. */
  day: string;
  /** Study day of the last finished Daily; null before the first one. */
  lastDaily: string | null;
  /** "HH:MM" when a study day starts (SharedSettings.dayStart). */
  dayStart: string;
  /** Vault name for the tap link (Obsidian switches to that vault first). */
  vault: string;
}

export function widgetStatus(events: readonly AnyEvent[], today: string, o: { dayStart: string; vault: string }): WidgetStatus {
  const records = dayRecords(events);
  const s = streak(records, today);
  let lastDaily: string | null = null;
  for (const r of records.values()) if (r.dailyFinished && r.day <= today && (lastDaily === null || r.day > lastDaily)) lastDaily = r.day;
  return { current: s.current, best: s.best, todayDone: s.todayDone, day: today, lastDaily, dayStart: o.dayStart, vault: o.vault };
}

export const widgetPath = (deviceId: string) => joinPath(WIDGET_DIR, `${deviceId}.json`);

export function encodeWidgetStatus(status: WidgetStatus): string {
  return encodeVersioned(status, { version: WIDGET_SCHEMA_VERSION });
}

/**
 * Writes this device's status file only if its content changed: Remotely Save syncs every write. Returns whether it
 * wrote.
 */
export async function writeWidgetStatus(storage: StorageAdapter, deviceId: string, status: WidgetStatus): Promise<boolean> {
  const path = widgetPath(deviceId);
  const text = encodeWidgetStatus(status);
  const old = (await storage.exists(path)) ? await storage.readText(path).catch(() => null) : null;
  if (old === text) return false;
  await storage.writeText(path, text);
  return true;
}

/** Where the tap link leads: today's Daily (the unfinished run to resume, else a new run), or Home once it is done. */
export function dailyLink(events: readonly AnyEvent[], today: string): { route: "session"; params: { id: string } } | { route: "home"; params: Record<string, never> } {
  if (dayRecords(events).get(today)?.dailyFinished) return { route: "home", params: {} };
  const run = dailyRun(events, today);
  return { route: "session", params: { id: run.resume ?? run.nextId } };
}
