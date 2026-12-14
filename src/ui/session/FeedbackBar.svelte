<!--
  After an answer: Correct / Partly right / Not quite, in the space under the task card; "Next" moves on. The flag
  button disables the answered task for later (opening its reasons keeps the bar up).
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { fly } from "svelte/transition";
  import { phoneLayout } from "../canvas-context";
  import type { FlagReason } from "../../core/session/runner";
  import type { GradeResult } from "../../core/tasks";
  import { verdictText, type Verdict } from "../tasks/model";
  import FlagButton from "./FlagButton.svelte";

  let {
    verdict,
    result,
    onnext,
    onflag,
    onflagopen,
    flagged = false,
  }: { verdict: Verdict; result: GradeResult; onnext: () => void; onflag: (reason: FlagReason) => void; onflagopen?: () => void; flagged?: boolean } = $props();
  const phone = phoneLayout();
</script>

<div class="bar {verdict}" class:phone={phone.on} transition:fly={{ y: 24, duration: 180 }}>
  <span class="icon">{verdict === "correct" ? "✓" : verdict === "partial" ? "◐" : "✗"}</span>
  <p class="text">{verdictText(verdict, result)}</p>
  <FlagButton {onflag} onopen={onflagopen} done={flagged} up height={64} />
  <button type="button" class="next" onclick={onnext}>{tr("Next ›")}</button>
</div>

<style>
  .bar {
    position: absolute;
    left: 50px;
    top: 832px;
    width: 900px;
    height: 120px;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 22px;
    padding: 0 28px;
    border: 1px solid var(--su-card-border);
    border-radius: 16px;
    background: #0b0b0b;
  }

  .icon {
    width: 64px;
    height: 64px;
    border-radius: 50%;
    font-size: 34px;
    font-weight: 900;
    line-height: 64px;
    text-align: center;
    color: #000000;
  }

  .correct .icon {
    background: var(--su-accent);
  }
  .partial .icon {
    background: #f39c12;
  }
  .wrong .icon {
    background: var(--su-danger);
  }

  .text {
    flex: 1;
    font-size: 30px;
    font-weight: 700;
    color: #ffffff;
  }

  .next {
    text-align: center;
    height: 64px;
    padding: 0 30px;
    border-radius: 12px;
    background: #ffffff;
    font-size: 22px;
    font-weight: 700;
    color: #000000;
  }

  /* Phone stage (beta.7): fills the bottom bar. */
  .bar.phone {
    position: static;
    width: 100%;
    height: 100px;
    gap: 14px;
    padding: 0 16px;
  }

  .phone .icon {
    flex: none;
    width: 52px;
    height: 52px;
    font-size: 28px;
    line-height: 52px;
  }

  .phone .text {
    font-size: 24px;
  }

  .phone .next {
    padding: 0 22px;
  }
</style>
