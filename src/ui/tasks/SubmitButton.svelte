<!-- The "Check" button of a task card: dark pill on the white card, 64 px high (touch). -->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { disabled = false, onclick, children }: { disabled?: boolean; onclick: () => void; children: Snippet } = $props();
</script>

<button class="su-task-submit" type="button" {disabled} onclick={() => !disabled && onclick()}>{@render children()}</button>

<style>
  .su-task-submit {
    text-align: center;
    align-self: flex-end;
    flex: none;
    min-width: 200px;
    height: 64px;
    padding: 0 32px;
    margin-top: auto;
    border-radius: 14px;
    background: var(--su-accent);
    color: #000000;
    font-size: 24px;
    font-weight: 700;
  }

  .su-task-submit:disabled {
    opacity: 0.3;
  }

  .su-task-submit:not(:disabled):active {
    opacity: 0.75;
  }
</style>
