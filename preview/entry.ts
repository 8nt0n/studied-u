// Preview harness entry: mounts the same App as the plugin, with FakeServices, outside Obsidian.
// The route and its params come from the URL hash: index.html#calendar?event=exam-informatik-systeme
import { mount } from "svelte";
import App from "../src/ui/App.svelte";
import { createFakeServices } from "../src/ui/fake";
import { formatLocation, parseLocation, Router } from "../src/ui/router.svelte";
import { isLang, setLang } from "../src/core/i18n";

/** file:// URL of the vault root used for icons and other vault files (set by scripts/preview.mjs). */
declare const __SU_VAULT_URL__: string;

function vaultUrl(vaultPath: string): string {
  const base = __SU_VAULT_URL__.endsWith("/") ? __SU_VAULT_URL__ : `${__SU_VAULT_URL__}/`;
  return base + vaultPath.split("/").map(encodeURIComponent).join("/");
}

if (new URLSearchParams(location.search).has("frame")) document.body.classList.add("su-debug-frame");

const start = parseLocation(location.hash);
const lang = start.params.lang;
if (isLang(lang)) setLang(lang);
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

// Translation check: --state overflow=1 logs text that does not fit its box (or runs off the stage).
if (start.params.overflow) {
  window.setTimeout(() => {
    const path = (el: Element): string => {
      const parts: string[] = [];
      for (let e: Element | null = el; e && e.id !== "app" && parts.length < 4; e = e.parentElement) {
        const cls = [...e.classList].filter((c) => !c.startsWith("svelte-")).slice(0, 2).join(".");
        parts.unshift(e.tagName.toLowerCase() + (cls ? `.${cls}` : ""));
      }
      return parts.join(">");
    };
    for (const el of document.querySelectorAll<HTMLElement>("#app *")) {
      if (![...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())) continue;
      const s = getComputedStyle(el);
      if (s.display === "none" || s.visibility === "hidden" || el.clientWidth === 0) continue;
      const x = el.scrollWidth - el.clientWidth;
      const y = /(auto|scroll)/.test(s.overflowY) ? 0 : el.scrollHeight - el.clientHeight;
      const off = el.getBoundingClientRect().right - document.documentElement.clientWidth;
      if (x > 2 || y > 2 || off > 2) {
        console.warn(`[overflow] ${path(el)} x=${x} y=${y} off=${Math.round(off)} "${(el.textContent ?? "").trim().slice(0, 60)}"`);
      }
    }
  }, 1500);
}
