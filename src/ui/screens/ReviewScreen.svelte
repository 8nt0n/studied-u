<!--
  Review inbox (plan §3.3 step 3): one card per note, source blocks left, proposed stats right.
  Route params: note=<vault path> selects the note. Reachable from Settings and from Stats (badge).
  Accepting writes IDs into the note and creates the stats: main device only (otherwise disabled with the reason).
-->
<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import BlockRow from "../review/BlockRow.svelte";
  import { acceptPlan, selectedNote, statCount } from "../review/model";
  import NoteList from "../review/NoteList.svelte";
  import { getServices } from "../services";
  import ActionButton from "../shared/ActionButton.svelte";
  import Emoji from "../shared/Emoji.svelte";
  import PageHeader from "../shared/PageHeader.svelte";
  import PagePanel from "../shared/PagePanel.svelte";
  import type { ReviewStatVM, ReviewVM } from "../vm/review";
  import type { ScreenProps } from "./types";

  let { params }: ScreenProps = $props();

  const services = getServices();
  let vm = $state<ReviewVM | null>(null);
  let status = $state("");
  let busy = $state(false);
  /** Saves run in order; accept/reject wait for them. */
  let pending: Promise<unknown> = Promise.resolve();

  const note = $derived(vm ? selectedNote(vm.notes, params.note) : null);
  const reason = $derived(vm?.readOnlyReason ?? "");

  async function reload() {
    vm = await services.review.load();
  }

  let unsubscribe = () => {};
  onMount(() => {
    void reload();
    unsubscribe = services.review.subscribe(() => void (busy ? null : reload()));
  });
  onDestroy(() => unsubscribe());

  function report(e: unknown) {
    status = `Failed: ${e instanceof Error ? e.message : String(e)}`;
  }

  function save(file: string, hash: string, stats: ReviewStatVM[]) {
    const block = vm?.notes.find((n) => n.file === file)?.blocks.find((b) => b.hash === hash);
    if (block) block.stats = stats;
    pending = pending.then(() => services.review.save(file, hash, stats)).catch(report);
  }

  async function run(fn: () => Promise<string>) {
    if (busy) return;
    busy = true;
    try {
      await pending;
      status = await fn();
      await reload();
    } catch (e) {
      report(e);
    } finally {
      busy = false;
    }
  }

  function acceptBlocks(file: string, hashes: string[]) {
    const blocks = vm?.notes.find((n) => n.file === file)?.blocks.filter((b) => hashes.includes(b.hash)) ?? [];
    const plan = acceptPlan(blocks);
    void run(async () => {
      if (plan.reject.length) await services.review.reject(file, plan.reject);
      const r = plan.accept.length ? await services.review.accept(file, plan.accept) : { created: 0, stale: 0, retry: 0 };
      return `${r.created} stat${r.created === 1 ? "" : "s"} created${r.stale ? `, ${r.stale} changed block${r.stale === 1 ? "" : "s"} sent back to extraction` : ""}${r.retry ? `, ${r.retry} block${r.retry === 1 ? "" : "s"} kept (the note changed, accept again)` : ""}${plan.reject.length ? `, ${plan.reject.length} empty block${plan.reject.length === 1 ? "" : "s"} rejected` : ""}.`;
    });
  }

  function acceptMistake(key: string) {
    void run(() => services.review.acceptMistake(key));
  }

  function declineMistake(key: string) {
    void run(async () => {
      await services.review.declineMistake(key);
      return "Not now. It comes back only if the mistake happens twice more within 14 days.";
    });
  }

  function rejectBlocks(file: string, hashes: string[]) {
    void run(async () => {
      await services.review.reject(file, hashes);
      return `${hashes.length} block${hashes.length === 1 ? "" : "s"} rejected (they come back if their text changes).`;
    });
  }
</script>

<div class="review" data-screen="review">
  <PageHeader title="Review" />

  {#if vm}
    <p class="summary">
      {#if vm.notes.length}{vm.notes.length} note{vm.notes.length === 1 ? "" : "s"} · {statCount(vm.notes)} proposed stats{:else if !vm.mistakes.length}Inbox empty{/if}{#if vm.mistakes.length}{vm.notes.length ? " · " : ""}{vm.mistakes.length} repeated mistake{vm.mistakes.length === 1 ? "" : "s"}{/if}
    </p>
    <div class="list">
      {#if vm.mistakes.length}
        <section class="mistakes" aria-label="Your typical mistakes">
          <h3>Your typical mistakes</h3>
          {#each vm.mistakes as m (m.key)}
            <div class="mistake">
              <p class="m-text">{m.text}</p>
              <p class="m-meta">{m.subjectName} · {m.category}: {m.count}× in 14 days</p>
              <div class="m-actions">
                <ActionButton variant="primary" disabled={!vm.canWrite || busy} title={reason} onclick={() => acceptMistake(m.key)}>Add as skill</ActionButton>
                <ActionButton disabled={!vm.canWrite || busy} title={reason} onclick={() => declineMistake(m.key)}>Not now</ActionButton>
              </div>
            </div>
          {/each}
        </section>
      {/if}
      <NoteList notes={vm.notes} selected={note?.file ?? null} onselect={(file) => services.navigate("review", { note: file })} />
    </div>

    {#if note}
      {#key note.file}
        <PagePanel title={note.title} meta="{note.subjectName}{note.areaName ? ` · ${note.areaName}` : ''}">
          <div class="toolbar">
            <p class="info">
              {#if !vm.canWrite}
                <span class="locked">{vm.readOnlyReason}</span>
              {:else}
                {note.blocks.length} block{note.blocks.length === 1 ? "" : "s"}{note.cardLinks ? ` · ${note.cardLinks} flashcard${note.cardLinks === 1 ? "" : "s"} linked` : ""}
              {/if}
            </p>
            <ActionButton variant="primary" disabled={!vm.canWrite || busy} title={reason} onclick={() => acceptBlocks(note.file, note.blocks.map((b) => b.hash))}>Accept all</ActionButton>
            <ActionButton disabled={!vm.canWrite || busy} title={reason} onclick={() => rejectBlocks(note.file, note.blocks.map((b) => b.hash))}>Reject all</ActionButton>
          </div>
          {#if status}<p class="status" role="status">{status}</p>{/if}
          {#each note.blocks as block (`${note.file}:${block.hash}`)}
            <BlockRow
              {block}
              canWrite={vm.canWrite && !busy}
              disabledReason={reason}
              onsave={(stats) => save(note.file, block.hash, stats)}
              onaccept={() => acceptBlocks(note.file, [block.hash])}
              onreject={() => rejectBlocks(note.file, [block.hash])}
            />
          {/each}
        </PagePanel>
      {/key}
    {:else}
      <PagePanel title="Nothing to review">
        <div class="empty">
          <Emoji name="inbox_tray_3d.png" size={96} />
          <p>New proposals appear here after notes are extracted: edit a note, or run “Extract a subject” in Settings › Maintenance.</p>
          {#if status}<p class="status" role="status">{status}</p>{/if}
          <div class="empty-actions">
            <ActionButton onclick={() => services.navigate("stats")}>Open Stats</ActionButton>
            <ActionButton onclick={() => services.navigate("settings", { section: "maintenance" })}>Maintenance</ActionButton>
          </div>
        </div>
      </PagePanel>
    {/if}
  {/if}
</div>

<style>
  .review {
    position: absolute;
    inset: 0;
  }

  .summary {
    position: absolute;
    left: 88px;
    top: 128px;
    font-size: 20px;
    line-height: 32px;
    color: var(--su-muted);
  }

  .list {
    position: absolute;
    left: 68px;
    top: 173px;
    width: 560px;
    height: 808px;
    overflow-y: auto;
    scrollbar-width: none;
  }

  .list::-webkit-scrollbar {
    display: none;
  }

  .mistakes {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-bottom: 18px;
  }

  .mistakes h3 {
    padding-left: 20px;
    font-size: 20px;
    font-weight: 700;
    line-height: 28px;
    color: var(--su-muted);
  }

  .mistake {
    padding: 14px 20px;
    border: 1px solid var(--su-muted);
    border-radius: 11px;
    background: var(--su-panel);
  }

  .m-text {
    font-size: 22px;
    font-weight: 600;
    line-height: 28px;
  }

  .m-meta {
    margin-top: 4px;
    font-size: 18px;
    line-height: 24px;
    color: var(--su-muted);
  }

  .m-actions {
    display: flex;
    gap: 10px;
    margin-top: 12px;
  }

  .toolbar {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 18px;
  }

  .info {
    flex: 1;
    font-size: 20px;
    line-height: 26px;
    color: var(--su-muted);
  }

  .locked {
    color: var(--su-grade-open);
  }

  .status {
    margin-bottom: 14px;
    font-size: 18px;
    line-height: 24px;
    color: var(--su-accent);
  }

  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 24px;
    padding-top: 150px;
    font-size: 22px;
    line-height: 32px;
    color: var(--su-muted);
    text-align: center;
  }

  .empty p {
    max-width: 640px;
  }

  .empty-actions {
    display: flex;
    gap: 12px;
  }
</style>
