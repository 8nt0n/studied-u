<!-- Gear button at the top right (48 x 48, mockup 1844,21): navigates to the Settings page. -->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { getServices } from "../services";
  import { gearPath } from "./gear";

  const services = getServices();
  const path = gearPath();
</script>

<button class="gear" aria-label={tr("Settings")} onclick={() => services.navigate("settings")}>
  <svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true">
    <path d={path} fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round" />
    <circle cx="24" cy="23" r="5.6" fill="none" stroke="currentColor" stroke-width="1.1" />
  </svg>
</button>

<style>
  .gear {
    display: block;
    width: 48px;
    height: 48px;
    border: 1px solid var(--su-card-border);
    border-radius: 12px;
    color: #5a5a5a;
    flex: none;
  }

  .gear svg {
    margin: -1px;
  }

  .gear:active {
    background: #111111;
  }
</style>
