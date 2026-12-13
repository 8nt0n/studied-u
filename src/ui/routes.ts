// Route names and URL-hash helpers. Plain TypeScript (no runes), so it is unit-tested;
// the Router class lives in router.svelte.ts and re-exports everything here.

/** One screen per route (src/ui/screens/<Name>Screen.svelte). scripts/preview.mjs parses this list. */
export const ROUTES = ["home", "session", "calendar", "stats", "trophies", "settings", "review", "wrapup"] as const;
export type Route = (typeof ROUTES)[number];
export type RouteParams = Record<string, string>;

export function isRoute(value: unknown): value is Route {
  return typeof value === "string" && (ROUTES as readonly string[]).includes(value);
}

/** "#calendar?event=x&day=27" -> { route: "calendar", params: { event: "x", day: "27" } }. Unknown routes -> home. */
export function parseLocation(hash: string): { route: Route; params: RouteParams } {
  const raw = hash.replace(/^#\/?/, "");
  const q = raw.indexOf("?");
  let name = q === -1 ? raw : raw.slice(0, q);
  try {
    name = decodeURIComponent(name);
  } catch {
    // malformed escape: keep the raw name (falls back to home below)
  }
  const params: RouteParams = {};
  if (q !== -1) {
    for (const [k, v] of new URLSearchParams(raw.slice(q + 1))) params[k] = v;
  }
  return { route: isRoute(name) ? name : "home", params };
}

/** Inverse of parseLocation. */
export function formatLocation(route: Route, params: RouteParams = {}): string {
  const query = new URLSearchParams(params).toString();
  return `#${route}${query ? `?${query}` : ""}`;
}
