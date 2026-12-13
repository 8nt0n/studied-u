// Preview harness entry: mounts the same App as the plugin, with FakeServices, outside Obsidian.
// The route and its params come from the URL hash: index.html#calendar?event=exam-informatik-systeme
import { mount } from "svelte";
import App from "../src/ui/App.svelte";
import { createFakeServices } from "../src/ui/fake";
import { formatLocation, parseLocation, Router } from "../src/ui/router.svelte";

/** file:// URL of the vault root used for icons and other vault files (set by scripts/preview.mjs). */
declare const __SU_VAULT_URL__: string;

function vaultUrl(vaultPath: string): string {
  const base = __SU_VAULT_URL__.endsWith("/") ? __SU_VAULT_URL__ : `${__SU_VAULT_URL__}/`;
  return base + vaultPath.split("/").map(encodeURIComponent).join("/");
}

if (new URLSearchParams(location.search).has("frame")) document.body.classList.add("su-debug-frame");

const start = parseLocation(location.hash);
const router = new Router(start.route, start.params);
const services = createFakeServices({
  platform: "preview",
  resolveVaultPath: vaultUrl,
  navigate: (route, params) => router.navigate(route, params),
});

const target = document.getElementById("app");
if (!target) throw new Error("#app missing");
mount(App, { target, props: { services, router } });

// Keep the hash and the router in sync, so the preview can also be clicked through by hand.
router.subscribe((route, params) => {
  const hash = formatLocation(route, params);
  if (location.hash !== hash) history.replaceState(null, "", hash);
});
window.addEventListener("hashchange", () => {
  const next = parseLocation(location.hash);
  router.navigate(next.route, next.params);
});

Object.assign(window, { suRouter: router, suServices: services });
