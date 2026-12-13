import { type SharedSettings, defaultSharedSettings, normalizeSharedSettings } from "../model/settings";
import type { StorageAdapter } from "./adapter";
import { type JsonSpec, readJson, writeJson } from "./json";

export const SHARED_SETTINGS_PATH = "settings.json";

export const SHARED_SETTINGS_SPEC: JsonSpec<SharedSettings> = {
  version: 1,
  defaults: defaultSharedSettings,
  normalize: normalizeSharedSettings,
};

/** Missing file → defaults (nothing is written until the user changes something). */
export function loadSharedSettings(storage: StorageAdapter): Promise<SharedSettings> {
  return readJson(storage, SHARED_SETTINGS_PATH, SHARED_SETTINGS_SPEC);
}

export function saveSharedSettings(storage: StorageAdapter, settings: SharedSettings): Promise<void> {
  return writeJson(storage, SHARED_SETTINGS_PATH, normalizeSharedSettings(settings), SHARED_SETTINGS_SPEC);
}
