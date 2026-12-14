// FakeServices: the AppServices implementation used in Phase 0 by the plugin AND the preview harness.
// Data lives in the per-area files (home.ts, calendar.ts, session.ts, common.ts); this file only wires them.
import type { Route, RouteParams } from "../router.svelte";
import type { AppServices, HostActions } from "../services";
import { createFakeCalendarService, fakeCalendar } from "./calendar";
import { createFakeChat } from "./chat";
import { fakeMusic } from "./common";
import { fakeHome, localizeHome } from "./home";
import { createFakeReview } from "./review";
import { createFakeSettings } from "./settings";
import { MusicEngine } from "../music/engine";
import { createFakeStats } from "./stats";
import { createFakeTrophies } from "./trophies";
import { createFakeWrapup } from "./wrapup";
import { createFakeSessionService, fakeSession, fakeSessionWarning } from "./session";

export interface FakeServicesOptions {
  platform: AppServices["platform"];
  /** Turns a vault-relative path into a URL the WebView can load. */
  resolveVaultPath(vaultPath: string): string;
  /** Icon folder in the vault, default "emojis". */
  iconFolder?: string;
  navigate(route: Route, params: RouteParams): void;
  host?: HostActions;
}

/** Deep copy so a screen that mutates its view model can't change the shared fake data. */
function copy<T>(value: T): T {
  return structuredClone(value);
}

export function iconFileName(name: string): string {
  return /\.(png|webp|svg|jpe?g)$/i.test(name) ? name : `${name}.png`;
}

export function createFakeServices(options: FakeServicesOptions): AppServices {
  const iconFolder = (options.iconFolder ?? "emojis").replace(/^\/+|\/+$/g, "");
  // Shared by the fake Review/Settings: the main-device toggle in Settings enables/disables accepting.
  const device = { isMain: true };
  const review = createFakeReview(device);
  return {
    review,
    stats: createFakeStats(() => review.count()),
    settings: createFakeSettings(device, () => review.count()),
    session: createFakeSessionService(),
    calendar: createFakeCalendarService(),
    chat: createFakeChat(),
    wrapup: createFakeWrapup(),
    trophies: createFakeTrophies(),
    // Real engine (noise plays in a browser); the fake library's files don't exist.
    music: new MusicEngine({
      library: async () => copy(fakeMusic.library ?? []),
      fileUrl: async (track) => {
        throw new Error(`${track.title} is only fake data`);
      },
      loadPrefs: () => null,
      savePrefs: () => {},
    }),
    platform: options.platform,
    getHome: () => localizeHome(copy(fakeHome)),
    getCalendar: () => copy(fakeCalendar),
    getSession: (params) => copy(params?.toast === "1" ? fakeSessionWarning : fakeSession),
    getMusic: () => copy(fakeMusic),
    iconUrl: (name) => options.resolveVaultPath(`${iconFolder}/${iconFileName(name)}`),
    resourceUrl: (vaultPath) => options.resolveVaultPath(vaultPath.replace(/^\/+/, "")),
    navigate: (route, params = {}) => options.navigate(route, params),
    host: options.host,
  };
}
