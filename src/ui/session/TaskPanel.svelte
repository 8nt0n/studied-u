<!--
  The 1000x1000 task square on the right of TODO.png: thin rounded frame, the subject as heading, the task
  drawn inside. Children are positioned in the square's own px (0,0 = inside the 1 px border).
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { phoneLayout } from "../canvas-context";

  let { subjectName, children }: { subjectName: string; children: Snippet } = $props();
  const phone = phoneLayout();
</script>

<section class="panel" class:phone={phone.on}>
  <h2 class="subject">{subjectName}</h2>
  {@render children()}
</section>

<style>
  .panel {
    position: absolute;
    left: 875px;
    top: 32px;
    width: 1000px;
    height: 1000px;
    border: 1px solid var(--su-card-border);
    border-radius: 20px;
    background: var(--su-bg);
  }

  .subject {
    position: absolute;
    left: 26px;
    top: 22px;
    font-size: 24px;
    line-height: 30px;
    font-weight: 700;
    color: #ffffff;
    white-space: nowrap;
  }

  /* Phone stage (beta.7, Results): a block in the scrolling column, as tall as its content. */
  .panel.phone {
    position: relative;
    left: auto;
    top: auto;
    width: auto;
    height: auto;
    box-sizing: border-box;
    padding: 70px 22px 20px;
  }

  .phone .subject {
    left: 22px;
    top: 20px;
  }
</style>
