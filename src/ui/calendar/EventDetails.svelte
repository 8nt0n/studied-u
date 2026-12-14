<!--
  Body of the event panel: grade + upload (past exams), User-Description, attachments, Standing tree with exam
  readiness, and the scope editor ("Edit scope" swaps the Standing tree for the tick tree).
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import Emoji from "../shared/Emoji.svelte";
  import type { CalendarEventVM, ScopeEditorVM } from "../vm/calendar";
  import type { IsoDate } from "../vm/common";
  import GradeForm from "./GradeForm.svelte";
  import ExamAnalysis from "./ExamAnalysis.svelte";
  import { isPast, needsGrade, percent } from "./model";
  import ScopeEditor from "./ScopeEditor.svelte";
  import Section from "./Section.svelte";
  import StandingTree from "./StandingTree.svelte";

  let {
    event,
    today,
    editor = null,
    onsavegrade,
    onupload,
    onanalyze,
    oneditscope,
    onsavescope,
    oncancelscope,
    onpractisepack,
  }: {
    event: CalendarEventVM;
    today: IsoDate;
    /** Open scope editor (null = Standing tree). */
    editor?: ScopeEditorVM | null;
    onsavegrade: (eventId: string, points: number) => void | Promise<void>;
    onupload: (eventId: string, files: File[]) => Promise<string[]>;
    onanalyze?: (eventId: string, onProgress: (text: string) => void) => Promise<{ ok: boolean; message: string }>;
    oneditscope?: (eventId: string) => void;
    onsavescope?: (eventId: string, statIds: string[]) => void | Promise<void>;
    oncancelscope?: () => void;
    /** Starts "Practise pack"; resolves to a message to show when it couldn't start (null = it opened). */
    onpractisepack?: (folder: string) => Promise<string | null>;
  } = $props();

  let packNote = $state<string | null>(null);
  let packBusy = $state(false);

  async function practise(folder: string) {
    if (!onpractisepack || packBusy) return;
    packBusy = true;
    try {
      packNote = await onpractisepack(folder);
    } finally {
      packBusy = false;
    }
  }

  const showGrade = $derived(event.kind === "exam" && (needsGrade(event, today) || (isPast(event.date, today) && event.grade !== null)));
  const fileName = (path: string) => path.split("/").pop() ?? path;
</script>

<div class="details" data-event={event.id}>
  {#if showGrade}
    <div class="block grade">
      <GradeForm {event} onsave={(points) => onsavegrade(event.id, points)} onupload={(files) => onupload(event.id, files)} />
    </div>
  {/if}
  {#if event.description}
    <div class="block">
      <Section title={event.descriptionLabel}>
        <p class="description">{event.description}</p>
      </Section>
    </div>
  {/if}
  {#if event.attachments.length}
    <div class="block">
      <Section title={tr("Attachments")} gap={12}>
        <ul class="files">
          {#each event.attachments as path (path)}
            <li><Emoji name="page_facing_up_3d.png" size={28} /><span>{fileName(path)}</span></li>
          {/each}
        </ul>
      </Section>
    </div>
  {/if}
  {#if event.packs?.length && onpractisepack}
    <div class="block">
      <Section title={tr("Quiz packs")} gap={12}>
        <ul class="packs">
          {#each event.packs as pack (pack.folder)}
            <li data-pack={pack.folder}>
              <span class="pack-title">{pack.title} <span class="pack-count">{tr("({n} task)|({n} tasks)", { n: pack.tasks })}</span></span>
              <button class="practise" disabled={packBusy} onclick={() => practise(pack.folder)}>{tr("Practise pack")}</button>
            </li>
          {/each}
        </ul>
        {#if packNote}<p class="pack-note">{packNote}</p>{/if}
      </Section>
    </div>
  {/if}
  {#if event.kind === "exam" && isPast(event.date, today) && (event.attachments.length || event.analysis)}
    <div class="block"><ExamAnalysis {event} {onanalyze} /></div>
  {/if}
  {#if event.kind === "exam" || event.standing.length}
    <div class="block standing">
      {#if oneditscope && !editor}
        <button class="edit-scope" onclick={() => oneditscope?.(event.id)}>{tr("Edit scope")}</button>
      {/if}
      <Section title={event.standingLabel} note={event.standingNote} gap={editor ? 16 : 29}>
        {#if event.readiness !== undefined && event.readiness !== null && !editor}
          <p class="readiness" data-readiness={event.readiness}>
            {tr("Exam readiness")} <strong>{percent(event.readiness)}</strong>
            <span>{tr("(expected recall on {dateLabel})", { dateLabel: event.dateLabel })}</span>
          </p>
        {/if}
        {#if editor}
          <ScopeEditor {editor} onsave={(ids) => onsavescope?.(event.id, ids)} oncancel={() => oncancelscope?.()} />
        {:else}
          <StandingTree nodes={event.standing} />
        {/if}
      </Section>
    </div>
  {/if}
</div>

<style>
  .details {
    display: flex;
    flex-direction: column;
    gap: 47px;
  }

  .description {
    font-size: 32px;
    line-height: 39px;
    color: var(--cal-muted);
    white-space: pre-line;
  }

  .files {
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-size: 22px;
  }

  .files li {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .packs {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .packs li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    font-size: 26px;
  }

  .pack-count {
    color: var(--cal-muted);
    font-size: 22px;
  }

  .practise {
    flex: none;
    height: 52px;
    padding: 0 24px;
    border: 1px solid #ffffff;
    border-radius: 10px;
    font-size: 22px;
    color: #ffffff;
  }

  .practise:active {
    transform: scale(0.97);
  }

  .practise:disabled {
    opacity: 0.5;
  }

  .pack-note {
    margin-top: 10px;
    font-size: 22px;
    color: var(--cal-muted);
  }

  .standing {
    position: relative;
  }

  .edit-scope {
    position: absolute;
    right: 0;
    top: 0;
    height: 44px;
    padding: 0 20px;
    border: 1px solid var(--cal-muted);
    border-radius: 10px;
    font-size: 20px;
    color: #ffffff;
  }

  .edit-scope:active {
    transform: scale(0.97);
  }

  .readiness {
    margin: -12px 0 20px;
    font-size: 24px;
    color: var(--cal-muted);
  }

  .readiness strong {
    color: #ffffff;
  }

  .readiness span {
    font-size: 20px;
  }
</style>
