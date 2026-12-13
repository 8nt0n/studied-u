// Everything the UI needs from the outside world, handed to <App> and read by screens via context.
// Phase 0: FakeServices (src/ui/fake/index.ts) in both Obsidian and the preview harness.
// Later phases replace the getters with real data; screens keep calling the same interface.
import { getContext, setContext } from "svelte";
import type { Route, RouteParams } from "./router.svelte";
import type { CalendarService, CalendarVM } from "./vm/calendar";
import type { ChatService } from "./vm/chat";
import type { MusicService, MusicVM } from "./vm/common";
import type { HomeVM } from "./vm/home";
import type { ReviewService } from "./vm/review";
import type { SettingsService } from "./vm/settings";
import type { StatsService } from "./vm/stats";
import type { SessionService, SessionVM } from "./vm/session";
import type { TrophyService } from "./vm/trophies";
import type { WrapupService } from "./vm/wrapup";

export interface AppServices {
  /** Where the UI runs: inside Obsidian (desktop or mobile) or in the headless preview harness. */
  readonly platform: "obsidian" | "preview";

  getHome(): HomeVM;
  /**
   * Home with live data (Obsidian: TO-DO's, streak and mini calendar from the log). Absent in the preview, where
   * getHome() is all there is. Home shows getHome() first and swaps in this result.
   */
  loadHome?(): Promise<HomeVM>;
  /**
   * Calls fn when Home's data may have changed: the loop's data (log, task bank, settings such as "pretend today
   * is") or the view came back into focus. Returns the unsubscribe. Absent in the preview.
   */
  onDataChanged?(fn: () => void): () => void;
  /** Fake Calendar view model (preview only; the Calendar page uses `calendar.load()`). */
  getCalendar(): CalendarVM;
  /** Calendar page (route "calendar"): event notes, grades, uploads, scope, "+ Event". */
  readonly calendar: CalendarService;
  /** params = the session route's params (e.g. id, or toast=1 in the fake data for the 5-seconds-left state). */
  getSession(params?: RouteParams): SessionVM;
  /** Fake music data of Phase 0 (the player uses `music`). */
  getMusic(): MusicVM;
  /** The music player (top right); one engine per plugin, it keeps playing across pages. */
  readonly music: MusicService;
  /** Weekly Wrap-Up (route "wrapup"). */
  readonly wrapup: WrapupService;
  /** Trophies page and the toast for a new one. */
  readonly trophies: TrophyService;

  /** Agent chat on Home (plan §8.1, §9.6). */
  readonly chat: ChatService;

  /** Review inbox (route "review"): proposed stats per note, accept/reject/edit. */
  readonly review: ReviewService;
  /** Stats page (route "stats"): topic tree with mastery. */
  readonly stats: StatsService;
  /** Settings page (route "settings"). */
  readonly settings: SettingsService;
  /** Live session (route "session"): plan/resume, log, grading helpers, results, Repeatly offer. */
  readonly session: SessionService;

  /** Obsidian's MathJax (`renderMath` + `finishRenderMath`); absent in the preview (formulas show as plain text). */
  renderMath?(tex: string, display: boolean): HTMLElement;
  /** Resolves once renderMath works; formulas drawn before that show as text and are redone then. */
  mathReady?: Promise<void>;
  /** Obsidian's Markdown renderer into `el`; absent in the preview (plain paragraphs). */
  renderMarkdown?(markdown: string, el: HTMLElement): void;

  /** URL of an icon from the icon folder (default "emojis/"): iconUrl("fire_3d.png") or iconUrl("fire_3d"). */
  iconUrl(name: string): string;
  /** URL of any vault file (cover images, quiz HTML, exam PDFs), path relative to the vault root. */
  resourceUrl(vaultPath: string): string;

  /** Switch the page (same as the router's navigate). */
  navigate(route: Route, params?: RouteParams): void;

  /** Ways out of the full-screen app into the rest of Obsidian; absent in the preview harness. */
  readonly host?: HostActions;
}

export interface HostActions {
  /** Leave Studied.u for the rest of Obsidian (switches to another tab, or opens an empty one). */
  leave(): void;
  /** Open Obsidian's settings on the Studied.u tab. */
  openPluginSettings(): void;
}

const SERVICES_KEY = Symbol("studied-u.services");

export function setServices(services: AppServices): void {
  setContext(SERVICES_KEY, services);
}

export function getServices(): AppServices {
  const services = getContext<AppServices | undefined>(SERVICES_KEY);
  if (!services) throw new Error("[studied-u] getServices() called outside <App>");
  return services;
}
