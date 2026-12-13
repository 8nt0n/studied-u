import type { App } from "obsidian";
import type { Clock } from "../core/clock";
import type { DeviceSettings, SharedSettings } from "../core/model/settings";
import { LogWriter } from "../core/storage/log";
import { loadSharedSettings, saveSharedSettings } from "../core/storage/settings-file";
import { activeProxyUrl, withDevProxy } from "../core/ai/dev-proxy";
import type { SecretStore } from "../core/secrets";
import { getDeviceId } from "./device";
import { ObsidianSecretStore } from "./secrets";
import { VaultStorage } from "./storage";

/** Everything the app needs to read/write its data on this device. Nothing is written until something is used. */
export interface DataLayer {
  deviceId: string;
  storage: VaultStorage;
  secrets: SecretStore;
  log: LogWriter;
  loadShared(): Promise<SharedSettings>;
  saveShared(s: SharedSettings): Promise<void>;
}

export function createDataLayer(app: App, settings: DeviceSettings, clock?: Clock): DataLayer {
  const deviceId = getDeviceId(app);
  const storage = new VaultStorage(app.vault, settings.dataFolder);
  return {
    deviceId,
    storage,
    secrets: withDevProxy(new ObsidianSecretStore(app), () => activeProxyUrl(settings)),
    log: new LogWriter(storage, deviceId, clock),
    loadShared: () => loadSharedSettings(storage),
    saveShared: (s) => saveSharedSettings(storage, s),
  };
}
