import { type App, Platform } from "obsidian";
import { generateDeviceId, isValidDeviceId } from "../core/device";

const KEY = "studied-u-device-id";

/**
 * This device's ID. Generated once and kept in Obsidian's vault-specific localStorage (app.saveLocalStorage),
 * deliberately NOT in data.json, so it stays unique even if config sync is turned on later (plan §2).
 */
export function getDeviceId(app: App): string {
  const stored: unknown = app.loadLocalStorage(KEY);
  if (isValidDeviceId(stored)) return stored;
  const platform = Platform.isAndroidApp ? "android" : Platform.isIosApp ? "ios" : Platform.isMobile ? "mobile" : "desktop";
  const id = generateDeviceId(platform);
  app.saveLocalStorage(KEY, id);
  return id;
}
