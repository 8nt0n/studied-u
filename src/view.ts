import { finishRenderMath, ItemView, loadMathJax, MarkdownRenderer, normalizePath, renderMath, type WorkspaceLeaf } from "obsidian";
import { mount, unmount } from "svelte";
import { ICON_ID } from "./icons";
import type StudiedUPlugin from "./main";
import App from "./ui/App.svelte";
import { createSessionService, createUiServices, loadHome } from "./obsidian/ui-services";
import { createCalendarService } from "./obsidian/calendar-service";
import { createWrapupService } from "./obsidian/reflection";
import type { HomeVM } from "./ui/vm/home";
import { createFakeServices } from "./ui/fake";
import { inlineQuizFiles } from "./core/html/assets";
import { wrapQuiz } from "./core/html/kit";
import type { AppServices } from "./ui/services";
import { Router } from "./ui/router.svelte";

export const VIEW_TYPE = "studied-u-view";

/** The one Obsidian view that hosts the whole app (plan §1 "One plugin, one view"). */
export class StudiedUView extends ItemView {
  // Not a navigable view: opening a note while Studied.u is active opens a new tab instead of replacing it.
  override navigation = false;
  readonly router = new Router();
  private ui: ReturnType<typeof mount> | null = null;
  private services: AppServices | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: StudiedUPlugin,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE;
  }

  getDisplayText(): string {
    return "Studied.u";
  }

  override getIcon(): string {
    return ICON_ID;
  }

  override async onOpen(): Promise<void> {
    await this.plugin.loadLanguage();
    this.contentEl.empty();
    this.contentEl.addClass("su-view-content");
    const fake = createFakeServices({
      platform: "obsidian",
      resolveVaultPath: (path) => this.app.vault.adapter.getResourcePath(normalizePath(path)),
      iconFolder: this.plugin.settings.iconFolder,
      navigate: (route, params) => this.router.navigate(route, params),
      host: {
        leave: () => this.plugin.leave(),
        openPluginSettings: () => this.plugin.openSettingsTab(),
      },
    });
    // Everything but the fixed Home texts is real; fake only fills the gaps until the first load.
    const adapter = this.app.vault.adapter;
    const fakeHome = fake.getHome();
    // Until the first load: no fake streak/TO-DO's from the mockup, blank month.
    let lastHome: HomeVM = {
      ...fakeHome,
      sidebar: {
        ...fakeHome.sidebar,
        todos: [],
        upcoming: [],
        streak: { ...fakeHome.sidebar.streak, days: 0, valueLabel: "…" },
        miniCalendar: { ...fakeHome.sidebar.miniCalendar, score: null, rows: fakeHome.sidebar.miniCalendar.rows.map((r) => r.map((d) => ({ ...d, kind: "future" as const, eventIds: [] }))) },
      },
    };
    // Quizzes (plan §15.5): images of a vault quiz inlined as data: URLs, then CSP + theme + the SU kit on top.
    const htmlSource = async (payload: { file?: string; html?: string }, seed = "") => {
      let html = payload.html ?? "";
      if (payload.html === undefined && payload.file) {
        const file = normalizePath(payload.file);
        html = await inlineQuizFiles(await adapter.read(file), file, async (path) => {
          try {
            return new Uint8Array(await adapter.readBinary(normalizePath(path)));
          } catch {
            return null;
          }
        });
      }
      return wrapQuiz(html, { seed, fontCss: quizFontCss() });
    };
    const services: AppServices = {
      ...fake,
      ...createUiServices(this.plugin),
      calendar: createCalendarService(this.plugin),
      chat: this.plugin.chat(),
      music: this.plugin.music,
      trophies: this.plugin.trophies,
      wrapup: createWrapupService(this.plugin, () => this.plugin.loop.changes.trigger()),
      getHome: () => structuredClone(lastHome),
      loadHome: async () => (lastHome = await loadHome(this.plugin, fake.getHome())),
      onDataChanged: (fn) => {
        const off = this.plugin.loop.changes.subscribe(fn);
        // Back to this tab (from a note, or another Studied.u tab that finished a session).
        const ref = this.app.workspace.on("active-leaf-change", (leaf) => {
          if (leaf === this.leaf) fn();
        });
        return () => {
          off();
          this.app.workspace.offref(ref);
        };
      },
      // Session tasks: formulas with Obsidian's MathJax, lessons/card backs with its Markdown renderer.
      // Obsidian only loads MathJax for notes that show a formula. Not awaited: the first load takes seconds.
      mathReady: loadMathJax().catch((e: unknown) => console.warn("[studied-u] MathJax not available", e)),
      renderMath: (tex, display) => {
        const el = renderMath(tex, display);
        void finishRenderMath();
        return el;
      },
      renderMarkdown: (markdown, el) => void MarkdownRenderer.render(this.app, markdown, el, "", this),
      // Vault quiz files get a <base> so their images load inside the sandboxed srcdoc iframe (spike 5).
      session: createSessionService(this.plugin, { htmlSource }),
    };
    this.services = services;
    this.ui = mount(App, { target: this.contentEl, props: { services, router: this.router } });
    // Obsidian mobile turns horizontal swipes into drawer gestures (left/right sidebar) and a pull-down into the
    // command palette, listening on the document. Touches inside the canvas are ours (sidebar slider, toast swipe),
    // so they must not bubble out of the view. Pointer events (what the UI uses) are unaffected.
    for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"] as const) {
      this.registerDomEvent(this.contentEl, type, (event) => event.stopPropagation());
    }
  }

  /** Mounts the UI again with the same services and route (after a language change). */
  async remount(): Promise<void> {
    if (!this.ui || !this.services) return;
    await unmount(this.ui);
    this.ui = mount(App, { target: this.contentEl, props: { services: this.services, router: this.router } });
  }

  override async onClose(): Promise<void> {
    if (this.ui) {
      await unmount(this.ui);
      this.ui = null;
    }
  }
}

let fontCss: string | null = null;

/** SU Inter (400/600/700) for quizzes: the @font-face rules of the plugin's stylesheet, whose fonts are data: URLs. */
function quizFontCss(): string {
  if (fontCss !== null) return fontCss;
  const rules: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let list: CSSRuleList;
    try {
      list = sheet.cssRules;
    } catch {
      continue; // another origin's sheet
    }
    for (const rule of Array.from(list)) {
      // Duck-typed: instanceof fails for sheets of another window (popouts).
      if (!rule.cssText.startsWith("@font-face")) continue;
      const style = (rule as CSSFontFaceRule).style;
      const family = style.getPropertyValue("font-family").replace(/["']/g, "").trim();
      const weight = style.getPropertyValue("font-weight").trim();
      if (family === "SU Inter" && ["400", "600", "700"].includes(weight) && rule.cssText.includes("data:")) rules.push(rule.cssText);
    }
  }
  // Only cache a hit: before the stylesheet is in, try again next time.
  if (rules.length) fontCss = rules.join("\n");
  return rules.join("\n");
}
