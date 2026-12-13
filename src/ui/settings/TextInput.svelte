<!-- Single-line text field in the app style. `type="password"` for API keys (the value is never pre-filled). -->
<script lang="ts">
  let {
    value = $bindable(""),
    placeholder = "",
    type = "text",
    width = 320,
    label,
    onsubmit,
  }: { value?: string; placeholder?: string; type?: "text" | "password"; width?: number; label: string; onsubmit?: () => void } = $props();
</script>

<input
  class="su-input"
  {type}
  bind:value
  {placeholder}
  aria-label={label}
  autocomplete={type === "password" ? "new-password" : "off"}
  spellcheck="false"
  style:width="{width}px"
  onkeydown={(e) => e.key === "Enter" && onsubmit?.()}
/>

<style>
  .su-input {
    height: 48px;
    padding: 0 16px;
    border: 1px solid var(--su-card-border);
    border-radius: 11px;
    background: #000000;
    font-size: 20px;
    color: var(--su-text);
  }

  .su-input::placeholder {
    color: #5a5a5a;
  }

  .su-input:focus {
    border-color: var(--su-muted);
  }
</style>
