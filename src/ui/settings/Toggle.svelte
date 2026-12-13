<!-- On/off switch (56×32): green when on. -->
<script lang="ts">
  let { on, label, disabled = false, onchange }: { on: boolean; label: string; disabled?: boolean; onchange: (on: boolean) => void } = $props();
</script>

<button class="su-toggle" class:on role="switch" aria-checked={on} aria-label={label} {disabled} onclick={() => onchange(!on)}>
  <span class="knob"></span>
</button>

<style>
  .su-toggle {
    position: relative;
    display: block;
    flex: none;
    width: 60px;
    height: 34px;
    border: 1px solid var(--su-card-border);
    border-radius: 17px;
    background: #1b2028;
    transition: background 0.15s;
  }

  .su-toggle.on {
    border-color: var(--su-accent);
    background: var(--su-accent);
  }

  .knob {
    position: absolute;
    left: 3px;
    top: 3px;
    width: 26px;
    height: 26px;
    border-radius: 13px;
    background: #d9d9d9;
    transition: transform 0.15s;
  }

  .on .knob {
    transform: translateX(26px);
    background: #000000;
  }

  .su-toggle:disabled {
    opacity: 0.4;
    cursor: default;
  }
</style>
