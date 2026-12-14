// Settings page (plan §8.6) in the app style.
import type { AiLogSummary } from "../../core/ai/summary";
import type { BacklogAdvice } from "../../core/session/backlog";
import type { SettingsSubject } from "../../core/settings-ops";
import type { Lang, LangSetting } from "../../core/i18n";

export type { SettingsSubject };

export type KeyProvider = "deepseek" | "gemini";

export interface SettingsDaily {
  dailyMinutes: number;
  subjectsPerDaily: number;
  newStatsPerDay: number;
  dayStart: string;
}

export interface SettingsJobs {
  running: string | null;
  queued: number;
  failed: number;
  /** ISO time queued jobs wait for (off-peak / backoff). */
  waitingUntil: string | null;
}

export interface SettingsVM {
  /** Settings › Language: the setting, the language in use, and what "auto" means on this device. */
  language: { setting: LangSetting; current: Lang; app: Lang };
  /** Only whether a key is stored, never the value. */
  keys: Record<KeyProvider, boolean>;
  device: { isMainDevice: boolean; devMode: boolean; dataFolder: string; deviceId: string };
  subjects: SettingsSubject[];
  daily: SettingsDaily;
  triggerWords: string[];
  /** AI usage of this month (UTC) from the merged logs. */
  ai: { month: string; summary: AiLogSummary };
  jobs: SettingsJobs;
  reviewCount: number;
}

/** Backlog counter of the Daily (plan §6.1), core/session/backlog.ts. */
export type SettingsBacklog = BacklogAdvice;

/** Settings › Quiz packs (plan §15.3). */
export interface PacksVM {
  /** This device imports packs (main device). */
  main: boolean;
  /** "Last import 27.11. 14:02." or why nothing is imported here. */
  status: string;
  packs: PackRowVM[];
}

export interface PackRowVM {
  /** "packs/2026-12-03 Bio Klausur" */
  folder: string;
  title: string;
  /** Subject name. */
  subject: string | null;
  /** Event id of the exam it was made for. */
  exam: string | null;
  /** Tasks in pack.json. */
  entries: number;
  /** Tasks that pass the checks. */
  valid: number;
  /** Tasks of this pack in the task bank. */
  imported: number;
  /** Something was skipped. */
  problems: string[];
  /** Imported anyway. */
  warnings: string[];
}

export interface MaintenanceResult {
  ok: boolean;
  message: string;
}

export interface SettingsService {
  load(): Promise<SettingsVM>;
  /** The value goes straight to the SecretStore; "" clears it. */
  setKey(provider: KeyProvider, value: string): Promise<SettingsVM>;
  /** Returns an error text instead of saving when the data folder is invalid. */
  setDevice(patch: Partial<Pick<SettingsVM["device"], "isMainDevice" | "devMode" | "dataFolder">>): Promise<{ vm: SettingsVM; error: string | null }>;
  renameSubject(id: string, name: string): Promise<SettingsVM>;
  /** Saves the app language and reloads the view in it. */
  setLanguage(setting: LangSetting): Promise<SettingsVM>;
  setSubjectLanguage(id: string, language: Lang | null): Promise<SettingsVM>;
  setSubjectHidden(id: string, hidden: boolean): Promise<SettingsVM>;
  setAreaExcluded(folder: string, excluded: boolean): Promise<SettingsVM>;
  setDaily(patch: Partial<SettingsDaily>): Promise<SettingsVM>;
  setTriggerWords(words: string[]): Promise<SettingsVM>;
  /** Due core stats that don't fit into today's Daily, with the "longer Daily" suggestion. */
  backlog(): Promise<SettingsBacklog>;

  rescan(): Promise<MaintenanceResult>;
  /** Without `areaId`: every note of the subject. */
  extractSubject(subjectId: string, areaId?: string): Promise<MaintenanceResult>;
  regroup(): Promise<MaintenanceResult>;
  /** Dry run of "remove all IDs". */
  countIds(): Promise<{ total: number; notes: number }>;
  removeIds(): Promise<MaintenanceResult>;
  /** Live job queue state. Returns unsubscribe. */
  subscribeJobs(fn: (jobs: SettingsJobs) => void): () => void;
  /** Every pack in <data>/packs, checked without writing (absent in the preview). */
  packs?(): Promise<PacksVM>;
  /** Main device: imports the packs now, then lists them. */
  importPacks?(): Promise<PacksVM>;
  /** "Practise pack": today's Focus with only this pack's tasks. The run to open, or why there is none. */
  practisePack?(folder: string): Promise<{ sessionId?: string; message: string }>;
}
