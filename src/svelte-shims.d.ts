// Lets plain `tsc` type-check .ts files that import Svelte components and bundled assets.
// (svelte-check understands .svelte files itself.)
declare module "*.svelte" {
  import type { Component } from "svelte";
  const component: Component<Record<string, unknown>>;
  export default component;
}

declare module "*.css";

declare module "*.png" {
  const dataUrl: string;
  export default dataUrl;
}

declare module "*.woff2" {
  const dataUrl: string;
  export default dataUrl;
}
