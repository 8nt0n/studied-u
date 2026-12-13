<!--
  Top right corner of Home and Calendar: music player + settings gear (mockup: player 1655,22 176x46,
  gear 1844,21 48x48). Positions itself on the 1920x1080 canvas; drop it anywhere inside a screen.
-->
<script lang="ts">
  import MusicPlayer from "./MusicPlayer.svelte";
  import SettingsGear from "./SettingsGear.svelte";
</script>

<div class="top-bar">
  <div class="slot"><MusicPlayer /></div>
  <SettingsGear />
</div>

<style>
  .top-bar {
    position: absolute;
    left: 1655px;
    top: 21px;
    z-index: 20;
    display: flex;
    align-items: flex-start;
    gap: 13px;
  }

  .slot {
    margin-top: 1px;
  }
</style>
