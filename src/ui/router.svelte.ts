// Tiny runes-based router: one route + string params. One Router per mounted App (per Obsidian leaf
// or preview page); screens read it through context, the plugin calls navigate() on it.
import { getContext, setContext } from "svelte";
import { isRoute, ROUTES, type Route, type RouteParams } from "./routes";

export { formatLocation, isRoute, parseLocation, ROUTES, type Route, type RouteParams } from "./routes";

export class Router {
  route: Route = $state("home");
  params: RouteParams = $state({});
  private listeners = new Set<(route: Route, params: RouteParams) => void>();

  constructor(route: Route = "home", params: RouteParams = {}) {
    this.route = route;
    this.params = { ...params };
  }

  /** Switches the page. Unknown routes are rejected (returns false) instead of showing a blank canvas. */
  navigate(route: string, params: RouteParams = {}): boolean {
    if (!isRoute(route)) {
      console.warn(`[studied-u] unknown route "${route}", known: ${ROUTES.join(", ")}`);
      return false;
    }
    this.route = route;
    this.params = { ...params };
    for (const listener of this.listeners) listener(this.route, this.params);
    return true;
  }

  /** Changes one param of the current route (e.g. sidebar=open) without leaving the page. */
  setParam(key: string, value: string | null): void {
    const next = { ...this.params };
    if (value === null) delete next[key];
    else next[key] = value;
    this.navigate(this.route, next);
  }

  /** Called after every navigation (the preview uses it to keep location.hash in sync). */
  subscribe(listener: (route: Route, params: RouteParams) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

const ROUTER_KEY = Symbol("studied-u.router");

export function setRouter(router: Router): void {
  setContext(ROUTER_KEY, router);
}

export function getRouter(): Router {
  const router = getContext<Router | undefined>(ROUTER_KEY);
  if (!router) throw new Error("[studied-u] getRouter() called outside <App>");
  return router;
}
