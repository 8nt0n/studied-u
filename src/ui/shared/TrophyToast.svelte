<!-- Small toast for a new trophy, on every page (not over the session task's toast zone): tap = Trophies page. -->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { getServices } from "../services";
  import type { TrophyVM } from "../vm/trophies";

  const SHOW_MS = 5000;
  const services = getServices();
  let queue = $state<TrophyVM[]>([]);
  const shown = $derived(queue[0] ?? null);

  $effect(() => services.trophies.subscribe((t) => (queue = [...queue, t])));

  $effect(() => {
    if (!shown) return;
    const timer = setTimeout(() => (queue = queue.slice(1)), SHOW_MS);
    return () => clearTimeout(timer);
  });

  function open(): void {
    queue = [];
    services.navigate("trophies");
  }

  const FALLBACK = "sports_medal_3d.png";
</script>

{#if shown}
  <button class="trophy-toast" data-trophy-toast={shown.name} onclick={open}>
    <img src={services.iconUrl(shown.icon)} width="52" height="52" alt="" draggable="false" onerror={(e) => ((e.currentTarget as HTMLImageElement).src = services.iconUrl(FALLBACK))} />
    <span class="text">
      <span class="new">{tr("New trophy")}</span>
      <span class="name">{shown.name}</span>
    </span>
  </button>
{/if}

<style>
  .trophy-toast {
    position: absolute;
    left: 50%;
    top: 106px;
    z-index: 40;
    display: flex;
    align-items: center;
    gap: 14px;
    max-width: 620px;
    padding: 10px 26px 10px 16px;
    border: 1px solid var(--su-accent);
    border-radius: 14px;
    background: var(--su-panel);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.6);
    transform: translateX(-50%);
  }

  .text {
    display: flex;
    flex-direction: column;
    text-align: left;
  }

  .new {
    font-size: 16px;
    font-weight: 600;
    color: var(--su-accent);
  }

  .name {
    font-size: 22px;
    font-weight: 700;
    color: var(--su-text);
    white-space: nowrap;
  }
</style>
