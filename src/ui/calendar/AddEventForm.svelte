<!--
  "+ Event": a small form in the right panel (title, date, exam/event, subject, description). Saved as an event
  note (plan §7.1) until the chat agent (Phase 5) can create events.
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { untrack } from "svelte";
  import ActionButton from "../shared/ActionButton.svelte";
  import type { NewEventVM } from "../vm/calendar";
  import type { IsoDate } from "../vm/common";

  let {
    date,
    subjects,
    onsave,
    oncancel,
  }: {
    date: IsoDate;
    subjects: { id: string; name: string }[];
    onsave: (input: NewEventVM) => Promise<string[]>;
    oncancel: () => void;
  } = $props();

  let title = $state("");
  let day = $state(untrack(() => date));
  let kind: NewEventVM["kind"] = $state("exam");
  let subject = $state("");
  let description = $state("");
  let errors: string[] = $state([]);
  let saving = $state(false);

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    saving = true;
    try {
      errors = await onsave({ title, date: day, kind, subject: subject || null, description });
    } catch (err) {
      errors = [err instanceof Error ? err.message : String(err)];
    } finally {
      saving = false;
    }
  }
</script>

<form class="form" onsubmit={submit} data-form="new-event">
  <label class="field wide">
    <span>{tr("Title")}</span>
    <input type="text" bind:value={title} placeholder={tr("Informatik Systeme Test")} autocomplete="off" />
  </label>
  <div class="split">
    <label class="field">
      <span>{tr("Date")}</span>
      <input type="date" bind:value={day} />
    </label>
    <div class="field">
      <span>{tr("Type")}</span>
      <div class="toggle" role="radiogroup" aria-label={tr("Type")}>
        <button type="button" role="radio" aria-checked={kind === "exam"} class:on={kind === "exam"} onclick={() => (kind = "exam")}>{tr("Exam")}</button>
        <button type="button" role="radio" aria-checked={kind === "event"} class:on={kind === "event"} onclick={() => (kind = "event")}>{tr("Event")}</button>
      </div>
    </div>
    <label class="field">
      <span>{tr("Subject")}</span>
      <select bind:value={subject}>
        <option value="">{kind === "exam" ? tr("Pick a subject") : tr("No subject")}</option>
        {#each subjects as s (s.id)}
          <option value={s.id}>{s.name}</option>
        {/each}
      </select>
    </label>
  </div>
  <label class="field wide">
    <span>{tr("Description")} <em>{tr("(what the exam covers, in your words)")}</em></span>
    <textarea rows="4" bind:value={description} placeholder={tr("Everything from chapter … comes up")}></textarea>
  </label>
  {#if errors.length}
    <ul class="errors">
      {#each errors as e (e)}<li>{e}</li>{/each}
    </ul>
  {/if}
  <div class="actions">
    <ActionButton onclick={oncancel}>{tr("Cancel")}</ActionButton>
    <button class="save" type="submit" disabled={saving}>{saving ? tr("Saving …") : tr("Create")}</button>
  </div>
</form>

<style>
  .form {
    display: flex;
    flex-direction: column;
    gap: 26px;
    padding-top: 10px;
  }

  .split {
    display: flex;
    gap: 24px;
  }

  .field {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 8px;
    font-size: 22px;
    color: var(--cal-muted);
  }

  .field em {
    font-style: normal;
    font-size: 18px;
  }

  input,
  select,
  textarea {
    width: 100%;
    min-height: 56px;
    padding: 0 16px;
    border: 1px solid var(--cal-muted);
    border-radius: 10px;
    background: #000000;
    font-size: 26px;
    color: #ffffff;
    color-scheme: dark;
  }

  textarea {
    padding: 12px 16px;
    line-height: 34px;
    resize: none;
  }

  input:focus,
  select:focus,
  textarea:focus {
    border-color: var(--su-accent);
  }

  .toggle {
    display: flex;
    height: 56px;
    border: 1px solid var(--cal-muted);
    border-radius: 10px;
    overflow: hidden;
  }

  .toggle button {
    flex: 1;
    font-size: 24px;
    color: var(--cal-muted);
  }

  .toggle button.on {
    background: var(--su-exam);
    color: #ffffff;
  }

  .errors {
    font-size: 22px;
    color: #f85149;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 16px;
  }

  .save {
    height: 56px;
    padding: 0 32px;
    border-radius: 10px;
    background: var(--su-accent);
    font-size: 24px;
    font-weight: 600;
    color: #000000;
  }

  .save:disabled {
    opacity: 0.4;
  }
</style>
