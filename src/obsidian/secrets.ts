import type { App } from "obsidian";
import type { SecretId, SecretStore } from "../core/secrets";

/** SecretStore on Obsidian's SecretStorage (per device, never synced). */
export class ObsidianSecretStore implements SecretStore {
  constructor(private readonly app: App) {}

  get(id: SecretId): string | null {
    return this.app.secretStorage.getSecret(id) || null;
  }

  set(id: SecretId, value: string): void {
    this.app.secretStorage.setSecret(id, value);
  }
}
