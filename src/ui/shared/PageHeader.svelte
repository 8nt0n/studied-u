<!--
  Header of the Review/Stats/Settings pages, same geometry as the Calendar: logo top left (27,27), title centered
  at x 953 with the inset shadow, music player + gear top right.
-->
<script lang="ts">
  import BrandLogo from "../calendar/BrandLogo.svelte";
  import ShadowText from "../calendar/ShadowText.svelte";
  import TopBar from "./TopBar.svelte";

  let { title }: { title: string } = $props();
</script>

<div class="logo"><BrandLogo /></div>
<h1 class="page-title"><ShadowText>{title}</ShadowText></h1>
<TopBar />

<style>
  .logo {
    position: absolute;
    left: 27px;
    top: 27px;
  }

  .page-title {
    position: absolute;
    left: 953px;
    top: 33px;
    transform: translateX(-50%);
    font-size: 64px;
    font-weight: 700;
    line-height: 78px;
    white-space: nowrap;
  }
</style>
