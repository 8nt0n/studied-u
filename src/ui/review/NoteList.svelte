<!-- Left column of the Review inbox: one entry per note (title, subject · Lernbereich, number of proposals). -->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import type { ReviewNoteVM } from "../vm/review";

  let { notes, selected, onselect }: { notes: ReviewNoteVM[]; selected: string | null; onselect: (file: string) => void } = $props();
</script>

<ul class="note-list">
  {#each notes as note (note.file)}
    <li>
      <button class="entry" class:selected={note.file === selected} data-note={note.file} onclick={() => onselect(note.file)}>
        <span class="name">{note.title}</span>
        <span class="where">{note.subjectName}{note.areaName ? tr(" · {areaName}", { areaName: note.areaName }) : ""}</span>
        <span class="count">{note.blocks.reduce((n, b) => n + b.stats.length, 0)}</span>
      </button>
    </li>
  {/each}
</ul>

<style>
  .note-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .entry {
    position: relative;
    display: block;
    width: 100%;
    height: 82px;
    padding: 12px 70px 0 20px;
    border: 1px solid transparent;
    border-radius: 11px;
  }

  .entry.selected {
    border-color: var(--su-muted);
    background: var(--su-panel);
  }

  .entry:active {
    background: #111111;
  }

  .name,
  .where {
    display: block;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .name {
    font-size: 26px;
    font-weight: 700;
    line-height: 32px;
  }

  .where {
    margin-top: 2px;
    font-size: 18px;
    line-height: 24px;
    color: var(--su-muted);
  }

  .count {
    position: absolute;
    right: 20px;
    top: 24px;
    min-width: 34px;
    height: 34px;
    padding: 0 8px;
    border: 1px solid var(--su-card-border);
    border-radius: 17px;
    font-size: 18px;
    font-weight: 600;
    line-height: 32px;
    text-align: center;
  }
</style>
