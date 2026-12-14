<!--
  Feather + "Studied.u?" at the top left; tap -> Home. Uses the shared FeatherLogo.
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { getServices } from "../services";
  import FeatherLogo from "../shared/FeatherLogo.svelte";
  import ShadowText from "./ShadowText.svelte";

  const services = getServices();
</script>

<button class="logo" aria-label={tr("Studied.u? Home")} onclick={() => services.navigate("home")}>
  <span class="feather"><FeatherLogo width={38} /></span>
  <span class="word"><ShadowText>Studied.u?</ShadowText></span>
</button>

<style>
  .logo {
    position: relative;
    display: block;
    width: 214px;
    height: 44px;
  }

  .feather {
    position: absolute;
    left: 0;
    top: 0;
  }

  .word {
    position: absolute;
    left: 39px;
    top: 2px;
    font-size: 32px;
    font-weight: 700;
    line-height: 38.75px;
    white-space: nowrap;
  }
</style>
