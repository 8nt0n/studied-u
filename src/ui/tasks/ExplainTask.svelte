<!-- explain: a mini lesson, not graded (plan §4.1). "Got it" moves on. -->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import Card from "./Card.svelte";
  import Markdown from "./Markdown.svelte";
  import SubmitButton from "./SubmitButton.svelte";
  import type { RendererProps } from "./types";

  let { task, result, onanswer }: RendererProps<"explain"> = $props();
</script>

<Card>
  <p class="kicker">{tr("Mini lesson")}</p>
  <h3 class="title">{task.payload.title}</h3>
  <div class="body"><Markdown markdown={task.payload.markdown} /></div>
  <SubmitButton disabled={!!result} onclick={() => onanswer({ response: { type: "explain" } })}>{tr("Got it")}</SubmitButton>
</Card>

<style>
  .kicker {
    font-size: 18px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #58a6ff;
  }

  .title {
    margin-top: -14px;
    font-size: 34px;
    font-weight: 800;
  }

  .body {
    font-size: 24px;
    line-height: 1.5;
  }
</style>
