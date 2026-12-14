<!--
  Grade entry for a past exam (Notenpunkte 0-15, written into the event note's frontmatter) + exam upload
  (<input type=file>, works on Android: images/PDF are saved into <data>/Events/attachments and embedded).
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import Emoji from "../shared/Emoji.svelte";
  import type { CalendarEventVM } from "../vm/calendar";
  import { parseGrade } from "./model";
  import Section from "./Section.svelte";

  let {
    event,
    onsave,
    onupload,
  }: {
    event: CalendarEventVM;
    onsave: (points: number) => void | Promise<void>;
    onupload: (files: File[]) => Promise<string[]>;
  } = $props();

  let editing = $state(false);
  let text = $state("");
  let files: string[] = $state([]);
  let uploadState: "idle" | "saving" | "done" | "error" = $state("idle");
  let fileInput: HTMLInputElement | undefined = $state();

  const points = $derived(parseGrade(text));
  const invalid = $derived(text.trim() !== "" && points === null);
  const showForm = $derived(event.grade === null || editing);

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (points === null) return;
    await onsave(points);
    editing = false;
    text = "";
  }

  function edit() {
    text = String(event.grade ?? "");
    editing = true;
  }

  async function picked() {
    const chosen = [...(fileInput?.files ?? [])];
    if (!chosen.length) return;
    files = chosen.map((f) => f.name);
    uploadState = "saving";
    try {
      await onupload(chosen);
      uploadState = "done";
    } catch (e) {
      console.error("[studied-u] upload failed", e);
      uploadState = "error";
    }
    if (fileInput) fileInput.value = "";
  }
</script>

<Section title={tr("Grade")} note={tr("(0-15 points)")} gap={14}>
  {#if showForm}
    <form class="row" onsubmit={submit}>
      <input
        class="points"
        class:invalid
        type="text"
        inputmode="numeric"
        maxlength="2"
        placeholder="–"
        autocomplete="off"
        aria-label={tr("Grade in points, 0 to 15")}
        aria-invalid={invalid}
        bind:value={text}
      />
      <span class="of">/ 15</span>
      <button class="save" type="submit" disabled={points === null}>{tr("Save grade")}</button>
      <button class="upload" type="button" onclick={() => fileInput?.click()}>
        <Emoji name="outbox_tray_3d.png" size={32} />
        <span>{tr("Upload exam")}</span>
      </button>
    </form>
    <p class="hint" class:error={invalid}>
      {invalid ? tr("Enter a whole number from 0 to 15.") : tr("Upload the graded exam (PDF or photos) to find weak spots.")}
    </p>
  {:else}
    <div class="row">
      <span class="value">{event.grade} <span class="of">{tr("/ 15 points")}</span></span>
      <button class="ghost" type="button" onclick={edit}>{tr("Edit")}</button>
      <button class="upload" type="button" onclick={() => fileInput?.click()}>
        <Emoji name="outbox_tray_3d.png" size={32} />
        <span>{tr("Upload exam")}</span>
      </button>
    </div>
  {/if}
  {#if files.length}
    <ul class="files" aria-label={tr("Chosen files")}>
      {#each files as name (name)}
        <li><Emoji name="page_facing_up_3d.png" size={24} /><span>{name}</span></li>
      {/each}
      <li class="later">
        {uploadState === "saving" ? tr("Saving …") : uploadState === "error" ? tr("Saving failed.") : tr("Saved to the event note. The exam analysis comes in a later version.")}
      </li>
    </ul>
  {/if}
  <input
    class="file"
    type="file"
    accept="application/pdf,image/*"
    multiple
    tabindex="-1"
    aria-hidden="true"
    bind:this={fileInput}
    onchange={picked}
  />
</Section>

<style>
  .row {
    display: flex;
    align-items: center;
    gap: 16px;
    height: 56px;
  }

  .points {
    width: 104px;
    height: 56px;
    border: 1px solid var(--cal-muted);
    border-radius: 10px;
    background: #000000;
    font-size: 32px;
    font-weight: 600;
    line-height: 54px;
    text-align: center;
    color: #ffffff;
  }

  .points::placeholder {
    color: var(--cal-muted);
  }

  .points:focus {
    border-color: var(--su-grade-open);
  }

  .points.invalid {
    border-color: #f85149;
  }

  .of {
    font-size: 32px;
    color: var(--cal-muted);
  }

  .value {
    font-size: 32px;
    font-weight: 700;
  }

  .value .of {
    font-weight: 400;
  }

  .save,
  .upload,
  .ghost {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 56px;
    padding: 0 24px;
    border-radius: 10px;
    font-size: 24px;
    font-weight: 600;
    white-space: nowrap;
  }

  .save {
    margin-left: 8px;
    background: var(--su-accent);
    color: #000000;
  }

  .save:disabled {
    opacity: 0.35;
    cursor: default;
  }

  .upload,
  .ghost {
    border: 1px solid var(--cal-muted);
    color: #ffffff;
  }

  .upload {
    padding-left: 16px;
  }

  .save:not(:disabled):active,
  .upload:active,
  .ghost:active {
    transform: scale(0.97);
  }

  .hint {
    margin-top: 12px;
    font-size: 20px;
    color: var(--cal-muted);
  }

  .hint.error {
    color: #f85149;
  }

  .files {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 14px;
    font-size: 20px;
  }

  .files li {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .files .later {
    color: var(--cal-muted);
  }

  .file {
    display: none;
  }
</style>
