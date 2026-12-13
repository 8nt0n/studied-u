/** API keys live per device in Obsidian's SecretStorage, never in synced files or data.json. */

export const SECRET_IDS = {
  deepseek: "studied-u-deepseek",
  gemini: "studied-u-gemini",
} as const;

export type SecretId = (typeof SECRET_IDS)[keyof typeof SECRET_IDS];

export interface SecretStore {
  /** null if not set (an empty string counts as not set). */
  get(id: SecretId): string | null;
  /** Empty string clears the secret. */
  set(id: SecretId, value: string): void;
}

export class MemorySecretStore implements SecretStore {
  private readonly map = new Map<string, string>();
  get(id: SecretId): string | null {
    return this.map.get(id) || null;
  }
  set(id: SecretId, value: string): void {
    if (value) this.map.set(id, value);
    else this.map.delete(id);
  }
}
