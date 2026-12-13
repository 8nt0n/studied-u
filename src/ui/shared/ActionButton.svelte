<!--
  Text button of the app pages. primary = green fill (the accent of bars/timeline), ghost = grey outline,
  danger = red outline. `disabled` greys it out; `title` explains why (e.g. not the main device).
-->
<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    variant = "ghost",
    size = "md",
    disabled = false,
    title = "",
    onclick,
    children,
  }: {
    variant?: "primary" | "ghost" | "danger";
    size?: "sm" | "md";
    disabled?: boolean;
    title?: string;
    onclick?: () => void;
    children: Snippet;
  } = $props();
</script>

<button class="su-action {variant} {size}" {disabled} title={title || undefined} aria-disabled={disabled} onclick={() => !disabled && onclick?.()}>
  {@render children()}
</button>

<style>
  .su-action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    flex: none;
    height: 48px;
    padding: 0 24px;
    border: 1px solid var(--su-card-border);
    border-radius: 11px;
    font-size: 20px;
    font-weight: 600;
    line-height: 24px;
    color: var(--su-text);
    white-space: nowrap;
  }

  .su-action.sm {
    height: 38px;
    padding: 0 16px;
    font-size: 18px;
    border-radius: 9px;
  }

  .primary {
    border-color: var(--su-accent);
    background: var(--su-accent);
    color: #000000;
  }

  .danger {
    border-color: var(--su-danger);
    color: var(--su-danger);
  }

  .su-action:not(:disabled):active {
    opacity: 0.7;
  }

  .su-action:disabled {
    cursor: default;
    opacity: 0.35;
  }
</style>
