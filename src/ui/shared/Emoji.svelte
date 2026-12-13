<!--
  A Fluent Emoji 3D icon from the vault's icon folder: <Emoji name="fire_3d.png" size={48} />.
  Size is in canvas pixels; the PNGs are 256x256, so they stay sharp at every scale.
-->
<script lang="ts">
  import { getServices } from "../services";

  let { name, size = 48, alt = "" }: { name: string; size?: number; alt?: string } = $props();

  const services = getServices();
</script>

<img class="emoji" src={services.iconUrl(name)} width={size} height={size} {alt} draggable="false" />

<style>
  .emoji {
    display: block;
    object-fit: contain;
    pointer-events: none;
  }
</style>
