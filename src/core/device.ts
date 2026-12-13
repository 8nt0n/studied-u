/** Device IDs name the per-device folders/files (log/<device>/, tasks/<subject>/<device>.json). */

const ID_RE = /^[a-z0-9][a-z0-9-]{2,39}$/;

export function isValidDeviceId(id: unknown): id is string {
  return typeof id === "string" && ID_RE.test(id);
}

/** "desktop-k3x9qa" / "android-p0d1zz": a readable platform hint plus 6 random base-36 chars. */
export function generateDeviceId(platform: string, random: () => number = Math.random): string {
  const hint = platform.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 16) || "device";
  let suffix = "";
  for (let i = 0; i < 6; i++) suffix += Math.floor(random() * 36).toString(36);
  return `${hint}-${suffix}`;
}
