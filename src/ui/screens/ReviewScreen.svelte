<!--
  Review inbox (plan §3.3 step 3): one card per note, source blocks left, proposed stats right.
  Route params: note=<vault path> selects the note. Reachable from Settings and from Stats (badge).
  Accepting writes IDs into the note and creates the stats: main device only (otherwise disabled with the reason).
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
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
    status = tr("Failed: {0}", { "0": e instanceof Error ? e.message : String(e) });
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
      return tr("{n} stat created{2}{3}{4}.|{n} stats created{2}{3}{4}.", { n: r.created, "2": r.stale ? tr(", {n} changed block sent back to extraction|, {n} changed blocks sent back to extraction", { n: r.stale }) : "", "3": r.retry ? tr(", {n} block kept (the note changed, accept again)|, {n} blocks kept (the note changed, accept again)", { n: r.retry }) : "", "4": plan.reject.length ? tr(", {n} empty block rejected|, {n} empty blocks rejected", { n: plan.reject.length }) : "" });
    });
  }

  function acceptMistake(key: string) {
    void run(() => services.review.acceptMistake(key));
  }

  function declineMistake(key: string) {
    void run(async () => {
      await services.review.declineMistake(key);
      return tr("Not now. It comes back only if the mistake happens twice more within 14 days.");
    });
  }

  function rejectBlocks(file: string, hashes: string[]) {
    void run(async () => {
      await services.review.reject(file, hashes);
      return tr("{n} block rejected (they come back if their text changes).|{n} blocks rejected (they come back if their text changes).", { n: hashes.length });
    });
  }
</script>

<div class="review" data-screen="review">
  <PageHeader title={tr("Review")} />

  {#if vm}
    <p class="summary">
      {#if vm.notes.length}{tr("{n} note · {2} proposed stats|{n} notes · {2} proposed stats", { n: vm.notes.length, "2": statCount(vm.notes) })}{:else if !vm.mistakes.length}{tr("Inbox empty")}{/if}{#if vm.mistakes.length}{tr("{0}{n} repeated mistake|{0}{n} repeated mistakes", { "0": vm.notes.length ? " · " : "", n: vm.mistakes.length })}{/if}
    </p>
    <div class="list">
      {#if vm.mistakes.length}
        <section class="mistakes" aria-label={tr("Your typical mistakes")}>
          <h3>{tr("Your typical mistakes")}</h3>
          {#each vm.mistakes as m (m.key)}
            <div class="mistake">
              <p class="m-text">{m.text}</p>
              <p class="m-meta">{tr("{subjectName} · {category}: {n}× in 14 days", { subjectName: m.subjectName, category: m.category, n: m.count })}</p>
              <div class="m-actions">
                <ActionButton variant="primary" disabled={!vm.canWrite || busy} title={reason} onclick={() => acceptMistake(m.key)}>{tr("Add as skill")}</ActionButton>
                <ActionButton disabled={!vm.canWrite || busy} title={reason} onclick={() => declineMistake(m.key)}>{tr("Not now")}</ActionButton>
              </div>
            </div>
          {/each}
        </section>
      {/if}
      <NoteList notes={vm.notes} selected={note?.file ?? null} onselect={(file) => services.navigate("review", { note: file })} />
    </div>

    {#if note}
      {#key note.file}
        <PagePanel title={note.title} meta="{note.subjectName}{note.areaName ? tr(" · {areaName}", { areaName: note.areaName }) : ''}">
          <div class="toolbar">
            <p class="info">
              {#if !vm.canWrite}
                <span class="locked">{vm.readOnlyReason}</span>
              {:else}
                {tr("{n} block{2}|{n} blocks{2}", { n: note.blocks.length, "2": note.cardLinks ? tr(" · {n} flashcard linked| · {n} flashcards linked", { n: note.cardLinks }) : "" })}
              {/if}
            </p>
            <ActionButton variant="primary" disabled={!vm.canWrite || busy} title={reason} onclick={() => acceptBlocks(note.file, note.blocks.map((b) => b.hash))}>{tr("Accept all")}</ActionButton>
            <ActionButton disabled={!vm.canWrite || busy} title={reason} onclick={() => rejectBlocks(note.file, note.blocks.map((b) => b.hash))}>{tr("Reject all")}</ActionButton>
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
      <PagePanel title={tr("Nothing to review")}>
        <div class="empty">
          <Emoji name="inbox_tray_3d.png" size={96} />
          <p>{tr("New proposals appear here after notes are extracted: edit a note, or run “Extract a subject” in Settings › Maintenance.")}</p>
          {#if status}<p class="status" role="status">{status}</p>{/if}
          <div class="empty-actions">
            <ActionButton onclick={() => services.navigate("stats")}>{tr("Open Stats")}</ActionButton>
            <ActionButton onclick={() => services.navigate("settings", { section: "maintenance" })}>{tr("Maintenance")}</ActionButton>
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
