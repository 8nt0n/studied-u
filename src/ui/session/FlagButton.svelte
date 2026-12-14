<!--
  Flag button (plan §4.3): a bad task is never planned again, and its stat gets a new task at the next generation.
  A tap opens the reasons; picking one calls onflag. `up` opens the list above the button (in the feedback bar).
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import type { FlagReason } from "../../core/session/runner";

  let {
    onflag,
    onopen,
    disabled = false,
    done = false,
    up = false,
    height = 52,
  }: { onflag: (reason: FlagReason) => void; onopen?: () => void; disabled?: boolean; done?: boolean; up?: boolean; height?: number } = $props();

  const REASONS: readonly { reason: FlagReason; label: string }[] = [
    { reason: "wrong", label: tr("The solution is wrong") },
    { reason: "unclear", label: tr("The question is unclear") },
    { reason: "too_easy", label: tr("Too easy") },
    { reason: "other", label: tr("Something else") },
  ];
  let open = $state(false);

  function toggle() {
    open = !open;
    if (open) onopen?.();
  }

  function pick(reason: FlagReason) {
    open = false;
    onflag(reason);
  }
</script>

<div class="su-flag">
  <button
    type="button"
    class="flag-toggle"
    class:done
    style:height="{height}px"
    disabled={disabled || done}
    aria-label={done ? tr("Task flagged") : tr("Flag this task")}
    aria-expanded={open}
    onclick={toggle}>{done ? tr("⚑ Flagged") : "⚑"}</button
  >
  {#if open && !done}
    <div class="flag-reasons" class:up role="menu">
      <p class="flag-title">{tr("What's wrong with this task?")}</p>
      {#each REASONS as r (r.reason)}
        <button type="button" class="flag-reason" role="menuitem" onclick={() => pick(r.reason)}>{r.label}</button>
      {/each}
      <button type="button" class="flag-cancel" onclick={() => (open = false)}>{tr("Cancel")}</button>
      <p class="flag-note">{tr("You won't get this task again; a new one is made later.")}</p>
    </div>
  {/if}
</div>

<style>
  .su-flag {
    position: relative;
  }

  .flag-toggle {
    min-width: 52px;
    padding: 0 16px;
    border: 1px solid var(--su-card-border);
    border-radius: 12px;
    font-size: 22px;
    font-weight: 600;
    color: var(--su-muted);
    text-align: center;
  }

  .flag-toggle:disabled {
    opacity: 0.4;
  }

  .flag-toggle.done {
    opacity: 1;
    border-color: var(--su-grade-open);
    color: var(--su-grade-open);
    font-size: 20px;
  }

  .flag-toggle:active {
    opacity: 0.6;
  }

  .flag-reasons {
    position: absolute;
    right: 0;
    top: calc(100% + 10px);
    z-index: 20;
    width: 380px;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 18px;
    border: 1px solid var(--su-card-border);
    border-radius: 16px;
    background: #0b0b0b;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.6);
  }

  .flag-reasons.up {
    top: auto;
    bottom: calc(100% + 10px);
  }

  .flag-title {
    margin: 0 0 4px;
    font-size: 20px;
    font-weight: 700;
    color: #ffffff;
  }

  .flag-reason,
  .flag-cancel {
    height: 52px;
    padding: 0 18px;
    border: 1px solid var(--su-card-border);
    border-radius: 12px;
    font-size: 19px;
    font-weight: 600;
    text-align: left;
    color: #ffffff;
  }

  .flag-cancel {
    color: var(--su-muted);
  }

  .flag-reason:active,
  .flag-cancel:active {
    opacity: 0.6;
  }

  .flag-note {
    margin: 2px 0 0;
    font-size: 15px;
    color: var(--su-muted);
  }
</style>
