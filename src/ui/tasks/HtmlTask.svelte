<!--
  html: a hand-made quiz in a sandboxed iframe (allow-scripts only: no parent DOM, no storage; spike 5), wrapped with
  CSP + theme + the SU kit (core/html/kit.ts, plan §15.5). The quiz posts {type: "studiedu:result", correct, total,
  done?, items?}; only messages from this iframe count. The last result is submitted with "Hand in", or by itself
  once the quiz says it is done. `items` rate each stat on its own.
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { onMount, untrack } from "svelte";
  import { phoneLayout } from "../canvas-context";
  import { getServices } from "../services";
  import { parseHtmlResult, type HtmlResult } from "./model";
  import SubmitButton from "./SubmitButton.svelte";
  import type { RendererProps } from "./types";

  let { task, result, onanswer, seed }: RendererProps<"html"> = $props();

  const services = getServices();
  const phone = phoneLayout();
  let frame = $state<HTMLIFrameElement | null>(null);
  let srcdoc = $state<string | null>(null);
  let latest = $state<HtmlResult | null>(null);
  let sent = false;

  function send() {
    if (sent || !latest) return;
    sent = true;
    onanswer({ response: { type: "html", correct: latest.correct, total: latest.total, items: latest.items } });
  }

  onMount(() => {
    const payload = untrack(() => task.payload);
    const quizSeed = untrack(() => `${seed}|${task.id}`);
    void services.session.htmlSource(payload, quizSeed).then((html) => (srcdoc = html));
    const win = frame?.ownerDocument.defaultView ?? window;
    const onMessage = (event: MessageEvent) => {
      if (!frame || event.source !== frame.contentWindow) return;
      const r = parseHtmlResult(event.data);
      if (!r || result) return;
      latest = r;
      if (r.done) send();
    };
    win.addEventListener("message", onMessage);
    return () => win.removeEventListener("message", onMessage);
  });
</script>

<div class="wrap" class:phone={phone.on}>
  <iframe bind:this={frame} title={tr("Quiz")} sandbox="allow-scripts" srcdoc={srcdoc ?? ""}></iframe>
</div>
<div class="bar" class:phone={phone.on}>
  <p class="score">
    {#if result}{Math.round(result.score * 100)} %{:else if latest}{tr("{correct} / {n} right so far", { correct: latest.correct, n: latest.total })}{:else}{tr("Answer the quiz above.")}{/if}
  </p>
  {#if !result}<SubmitButton disabled={!latest} onclick={send}>{tr("Hand in")}</SubmitButton>{/if}
</div>

<style>
  .wrap {
    position: absolute;
    left: 50px;
    top: 84px;
    width: 900px;
    height: 620px;
    overflow: hidden;
    border-radius: 16px;
    /* The kit's --su-panel: no white flash before a dark quiz paints. */
    background: #0d1117;
    border: 2px solid var(--su-card-border);
    box-sizing: border-box;
  }

  iframe {
    display: block;
    width: 100%;
    height: 100%;
    border: 0;
  }

  .bar {
    position: absolute;
    left: 50px;
    top: 720px;
    width: 900px;
    height: 80px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .score {
    font-size: 22px;
    color: #797979;
  }

  /* Phone stage (beta.7): the quiz takes the task area, the bar sits under it. */
  .wrap.phone {
    left: 12px;
    right: 12px;
    top: 0;
    bottom: 92px;
    width: auto;
    height: auto;
  }

  .bar.phone {
    left: 12px;
    right: 12px;
    top: auto;
    bottom: 0;
    width: auto;
  }
</style>
