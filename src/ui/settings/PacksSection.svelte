<!--
  Settings › Quiz packs (plan §15.3): every pack in <data>/packs with its check result. The main device imports
  them by itself after a sync; "Import now" runs it at once. Other devices only check them.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { getServices } from "../services";
  import ActionButton from "../shared/ActionButton.svelte";
  import type { PackRowVM, PacksVM } from "../vm/settings";
  import Row from "./Row.svelte";

  const services = getServices();
  const { settings } = services;
  let packs = $state<PacksVM | null>(null);
  let busy = $state(false);
  let error = $state<string | null>(null);
  /** Pack folder → why "Practise" didn't start (no tasks yet, all flagged). */
  let notes = $state<Record<string, string>>({});
  let starting = $state<string | null>(null);

  async function practise(folder: string) {
    if (!settings.practisePack || starting) return;
    starting = folder;
    try {
      const r = await settings.practisePack(folder);
      if (r.sessionId) services.navigate("session", { id: r.sessionId });
      else notes = { ...notes, [folder]: r.message };
    } finally {
      starting = null;
    }
  }

  async function run(fn: (() => Promise<PacksVM>) | undefined) {
    if (!fn) return;
    busy = true;
    try {
      packs = await fn();
      error = null;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
    }
  }

  onMount(() => void run(settings.packs));

  function line(p: PackRowVM): string {
    const parts = [p.subject ?? "no subject", p.exam ? `for ${p.exam}` : "no exam linked", `${p.valid} of ${p.entries} task${p.entries === 1 ? "" : "s"} OK`];
    if (packs?.main) parts.push(`${p.imported} imported`);
    return parts.join(" · ");
  }
</script>

{#if !settings.packs}
  <Row label="Quiz packs" desc="Packs are read from your vault in Obsidian, not in this preview." />
{:else}
  <Row label="Import" desc={error ?? packs?.status ?? "Checking the packs…"}>
    {#if packs?.main}
      <ActionButton disabled={busy} onclick={() => run(settings.importPacks)}>{busy ? "Importing…" : "Import now"}</ActionButton>
    {/if}
  </Row>
  {#if packs && !packs.packs.length}
    <Row label="No packs yet" desc="Ask Claude on your PC for a pack for an exam. It lands in Studied.u/packs/ and comes over with your next sync." />
  {/if}
  {#each packs?.packs ?? [] as p (p.folder)}
    <div class="pack" data-pack={p.folder}>
      <Row label={p.title} desc={line(p)}>
        {#if settings.practisePack && p.imported > 0}
          <ActionButton variant="primary" disabled={starting !== null} onclick={() => practise(p.folder)}>{starting === p.folder ? "Starting…" : "Practise"}</ActionButton>
        {/if}
      </Row>
      {#if p.problems.length || p.warnings.length || notes[p.folder]}
        <ul class="notes">
          {#if notes[p.folder]}<li class="problem">{notes[p.folder]}</li>{/if}
          {#each p.problems as msg, i (i)}<li class="problem">{msg}</li>{/each}
          {#each p.warnings as msg, i (i)}<li class="warning">{msg}</li>{/each}
        </ul>
      {/if}
    </div>
  {/each}
{/if}

<style>
  .notes {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px 0 14px;
    border-bottom: 1px solid #262b33;
    font-size: 17px;
    line-height: 23px;
  }

  .problem {
    color: #ff8a80;
  }

  .warning {
    color: var(--su-muted);
  }
</style>
