import type { RouteParams } from "../router.svelte";

/** Props every screen receives from App.svelte. */
export interface ScreenProps {
  /** Params of the current route, e.g. { sidebar: "open" } or { event: "exam-informatik-systeme" }. */
  params: RouteParams;
}
