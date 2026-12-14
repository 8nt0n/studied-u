<!-- Top right of the task square: the flag button (plan §4.3), time left of the running task and the Skip button (plan §6.6). -->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import type { FlagReason } from "../../core/session/runner";
  import { phoneLayout } from "../canvas-context";
  import FlagButton from "./FlagButton.svelte";
  import { clock } from "./format";

  let {
    secondsLeft,
    warning,
    paused,
    onskip,
    onflag,
    taskKey,
    disabled = false,
  }: { secondsLeft: number; warning: boolean; paused: boolean; onskip: () => void; onflag: (reason: FlagReason) => void; taskKey: string; disabled?: boolean } = $props();
  const phone = phoneLayout();
</script>

<div class="controls" class:phone={phone.on}>
  <!-- Keyed: an open reason list closes when the task changes (time out). -->
  {#key taskKey}<FlagButton {onflag} {disabled} up={phone.on} />{/key}
  <span class="time" class:warning>{paused ? tr("paused") : clock(secondsLeft)}</span>
  <button type="button" class="skip" {disabled} onclick={onskip}>{tr("Skip ›")}</button>
</div>

<style>
  .controls {
    position: absolute;
    right: 24px;
    top: 16px;
    display: flex;
    align-items: center;
    gap: 14px;
  }

  .time {
    min-width: 84px;
    height: 40px;
    padding: 0 12px;
    border: 1px solid var(--su-card-border);
    border-radius: 999px;
    font-size: 20px;
    font-weight: 700;
    line-height: 38px;
    text-align: center;
    color: #ffffff;
    font-variant-numeric: tabular-nums;
  }

  .warning {
    border-color: var(--su-today);
    color: var(--su-today);
  }

  .skip {
    text-align: center;
    height: 52px;
    padding: 0 22px;
    border: 1px solid var(--su-card-border);
    border-radius: 12px;
    font-size: 20px;
    font-weight: 600;
    color: var(--su-muted);
  }

  .skip:disabled {
    opacity: 0.4;
  }

  .skip:active {
    opacity: 0.6;
  }

  /* Phone stage (beta.7): a row in the bottom bar, flag left, time, Skip right. */
  .controls.phone {
    position: static;
    width: 100%;
    justify-content: space-between;
  }
</style>
