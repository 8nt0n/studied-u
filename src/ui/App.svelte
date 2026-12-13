<!--
  Root of the Studied.u UI. Mounted by the Obsidian view (src/view.ts) and by the preview harness
  (preview/entry.ts) with the same props. Renders the current route's screen inside the scaled canvas.
-->
<script lang="ts">
  import "./tokens.css";
  import { untrack, type Component } from "svelte";
  import Canvas from "./Canvas.svelte";
  import { setRouter, type Route, type Router } from "./router.svelte";
  import CalendarScreen from "./screens/CalendarScreen.svelte";
  import HomeScreen from "./screens/HomeScreen.svelte";
  import ReviewScreen from "./screens/ReviewScreen.svelte";
  import SessionScreen from "./screens/SessionScreen.svelte";
  import SettingsScreen from "./screens/SettingsScreen.svelte";
  import StatsScreen from "./screens/StatsScreen.svelte";
  import TrophiesScreen from "./screens/TrophiesScreen.svelte";
  import WrapUpScreen from "./screens/WrapUpScreen.svelte";
  import TrophyToast from "./shared/TrophyToast.svelte";
  import type { ScreenProps } from "./screens/types";
  import { setServices, type AppServices } from "./services";

  interface Props {
    services: AppServices;
    router: Router;
  }

  const props: Props = $props();
  // Both are fixed for the lifetime of the mounted app (one App per Obsidian leaf / preview page).
  const { services, router } = untrack(() => ({ services: props.services, router: props.router }));
  setServices(services);
  setRouter(router);

  const screens: Record<Route, Component<ScreenProps>> = {
    home: HomeScreen,
    session: SessionScreen,
    calendar: CalendarScreen,
    stats: StatsScreen,
    trophies: TrophiesScreen,
    settings: SettingsScreen,
    review: ReviewScreen,
    wrapup: WrapUpScreen,
  };

  const Screen = $derived(screens[router.route]);
  /** Routes with a phone layout (beta.7): on a portrait phone the rest say "Rotate your phone". */
  const PHONE_ROUTES: ReadonlySet<Route> = new Set<Route>(["home", "session"]);
</script>

<div class="su-root" data-route={router.route}>
  <Canvas phone={PHONE_ROUTES.has(router.route)} onhome={() => services.navigate("home")}>
    <Screen params={router.params} />
    <TrophyToast />
  </Canvas>
</div>
