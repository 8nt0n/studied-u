// Fake Settings page: in-memory settings with the dev vault's subjects; maintenance buttons only report.
import { DEFAULT_TRIGGER_WORDS } from "../../core/model/settings";
import type { SettingsService, SettingsVM } from "../vm/settings";
import { getLang } from "../../core/i18n";

function initial(isMain: boolean): SettingsVM {
  const area = (subject: string, name: string, excluded = false) => ({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name, folder: `Fächer/${subject}/${name}`, excluded });
  return {
    language: { setting: "auto", current: getLang(), app: "en" },
    keys: { deepseek: false, gemini: true },
    device: { isMainDevice: isMain, devMode: true, dataFolder: "Studied.u", deviceId: "laptop-3f9a" },
    subjects: [
      { id: "biologie", name: "Biologie", folderName: "Biologie", emoji: "🧬", folder: "Fächer/🧬 Biologie", hidden: false, language: null, areas: [area("🧬 Biologie", "1. Ökologie")] },
      { id: "deutsch", name: "Deutsch", folderName: "Deutsch", emoji: "🇩🇪", folder: "Fächer/🇩🇪 Deutsch", hidden: false, language: null, areas: [area("🇩🇪 Deutsch", "LB 1 - Sprache und Gesellschaft"), area("🇩🇪 Deutsch", "LB 2 - Meinungen und Diskurse")] },
      { id: "englisch", name: "Englisch", folderName: "Englisch", emoji: "📖", folder: "Fächer/📖 Englisch", hidden: true, language: null, areas: [area("📖 Englisch", "Teenage life")] },
      { id: "informatik-systeme-lk", name: "Informatik", folderName: "Informatik Systeme LK", emoji: "👨‍💻", folder: "Fächer/👨‍💻 Informatik Systeme LK", hidden: false, language: null, areas: [area("👨‍💻 Informatik Systeme LK", "Prozessmodellierung"), area("👨‍💻 Informatik Systeme LK", "Software-Engineering"), area("👨‍💻 Informatik Systeme LK", "Klasse 11 - alt"), area("👨‍💻 Informatik Systeme LK", "KOLL", true)] },
      { id: "mathe-lk", name: "Mathe LK", folderName: "Mathe LK", emoji: "🧮", folder: "Fächer/🧮 Mathe LK", hidden: false, language: null, areas: [area("🧮 Mathe LK", "1 - Grundlagen der Differentialrechnung"), area("🧮 Mathe LK", "TÜ_s", true)] },
    ],
    daily: { dailyMinutes: 15, subjectsPerDaily: 3, newStatsPerDay: 3, dayStart: "04:00" },
    triggerWords: [...DEFAULT_TRIGGER_WORDS],
    ai: { month: "2026-10", summary: { fallbacks: 3, byReason: { http_error: 2, invalid_json: 1 }, bySubject: {}, calls: 14, inTokens: 61_200, outTokens: 8_400, costUsd: 0.0774 } },
    jobs: { running: null, queued: 0, failed: 0, waitingUntil: null },
    reviewCount: 0,
  };
}

export function createFakeSettings(state: { isMain: boolean }, reviewCount: () => Promise<number>): SettingsService {
  const vm = initial(state.isMain);
  const snap = async () => ({ ...structuredClone(vm), reviewCount: await reviewCount() });
  const subject = (id: string) => vm.subjects.find((s) => s.id === id);
  return {
    load: snap,
    async setKey(p, value) {
      vm.keys[p] = value.trim() !== "";
      return snap();
    },
    async setDevice(patch) {
      if (patch.dataFolder !== undefined && /(^|\/)[._]/.test(patch.dataFolder)) return { vm: await snap(), error: 'Folder names must not start with "." or "_".' };
      Object.assign(vm.device, patch);
      state.isMain = vm.device.isMainDevice;
      return { vm: await snap(), error: null };
    },
    async setLanguage(setting) {
      vm.language.setting = setting;
      return snap();
    },
    async setSubjectLanguage(id, language) {
      const s = subject(id);
      if (s) s.language = language;
      return snap();
    },
    async renameSubject(id, name) {
      const s = subject(id);
      if (s) s.name = name.trim() || s.folderName;
      return snap();
    },
    async setSubjectHidden(id, hidden) {
      const s = subject(id);
      if (s) s.hidden = hidden;
      return snap();
    },
    async setAreaExcluded(folder, excluded) {
      for (const s of vm.subjects) for (const a of s.areas) if (a.folder === folder) a.excluded = excluded;
      return snap();
    },
    async setDaily(patch) {
      Object.assign(vm.daily, patch);
      return snap();
    },
    async setTriggerWords(words) {
      vm.triggerWords = [...words];
      return snap();
    },
    async backlog() {
      return { count: 24, growing: true, suggestedMinutes: vm.daily.dailyMinutes + 5 };
    },
    async rescan() {
      return { ok: true, message: "Scanned 172 notes, 5325 blocks (412 with IDs) in 840 ms." };
    },
    async extractSubject(id) {
      if (!state.isMain) return { ok: false, message: "Only the main device extracts stats." };
      return { ok: true, message: `Queued 12 notes of ${subject(id)?.name ?? id} for extraction.` };
    },
    async regroup() {
      if (!state.isMain) return { ok: false, message: "Only the main device regroups topics." };
      return { ok: true, message: "Queued 7 Lernbereiche for regrouping." };
    },
    async countIds() {
      return { total: 412, notes: 38 };
    },
    async removeIds() {
      if (!state.isMain) return { ok: false, message: "Only the main device may remove IDs." };
      return { ok: true, message: "Removed 412 IDs from 38 notes. Stats keep their history." };
    },
    subscribeJobs(fn) {
      fn({ ...vm.jobs });
      return () => {};
    },
  };
}
