<!-- Phase 0 placeholder page: centered title, the route params below (handy when testing navigation). -->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import type { Snippet } from "svelte";
  import type { RouteParams } from "../router.svelte";

  let { title, params, children }: { title: string; params: RouteParams; children?: Snippet } = $props();

  const paramText = $derived(
    Object.entries(params)
      .map(([k, v]) => `${k}=${v}`)
      .join(" · "),
  );
</script>

<section class="placeholder" data-screen={title.toLowerCase()}>
  <h1>{title}</h1>
  {#if paramText}
    <p class="params">{paramText}</p>
  {/if}
  {#if children}
    <div class="extra">{@render children()}</div>
  {/if}
  <p class="note">{tr("Phase 0 placeholder")}</p>
</section>

<style>
  .placeholder {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 16px;
  }

  h1 {
    font-size: 96px;
    font-weight: 800;
    letter-spacing: -1px;
  }

  .params {
    font-size: 24px;
    color: #9b9b9b;
  }

  .extra {
    display: flex;
    align-items: center;
    gap: 16px;
    font-size: 28px;
    font-weight: 600;
  }

  .note {
    position: absolute;
    bottom: 40px;
    font-size: 18px;
    color: #5b5b5b;
  }
</style>
