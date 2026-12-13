// The music player's host (plan §8.5): folders under <data>/music, per-device choice + volume in Obsidian's vault
// localStorage. File tracks are read into Blob URLs: same origin on every platform, so the analyser gets real samples.

import type { App } from "obsidian";
import { audioFileOf, buildLibrary } from "../core/music/library";
import { joinPath } from "../core/storage/adapter";
import { MusicEngine, type MusicPrefs } from "../ui/music/engine";
import type { DataLayer } from "./data";
import type { DeviceSettings } from "../core/model/settings";

const PREFS_KEY = "studied-u-music";
const MUSIC_FOLDER = "music";

export function createMusicEngine(p: { app: App; data: DataLayer; settings: DeviceSettings }): MusicEngine {
  const vaultPath = (rel: string) => joinPath(p.settings.dataFolder, rel);
  return new MusicEngine({
    async library() {
      const { storage } = p.data;
      const folders = new Map<string, string[]>();
      for (const folder of (await storage.list(MUSIC_FOLDER)).folders) {
        const type = folder.split("/").pop()!;
        folders.set(type, (await storage.list(folder)).files.map(vaultPath));
      }
      return buildLibrary(folders);
    },
    async fileUrl(track) {
      const { files } = await p.data.storage.list(joinPath(MUSIC_FOLDER, track.category));
      const file = audioFileOf(files, track.title);
      if (!file) throw new Error(`file of ${track.title} not found`);
      return URL.createObjectURL(new Blob([await p.app.vault.adapter.readBinary(vaultPath(file))]));
    },
    loadPrefs: () => {
      const raw: unknown = p.app.loadLocalStorage(PREFS_KEY);
      return raw && typeof raw === "object" ? (raw as MusicPrefs) : null;
    },
    savePrefs: (prefs) => p.app.saveLocalStorage(PREFS_KEY, prefs),
  });
}
