<!--
  Left half of TODO.png: subjects (dot + bold name + time left) with their topics below, a dotted grey
  track and the green line that shows how far the session has come. Positions come from layout.ts.
-->
<script lang="ts">
  import type { TimelineSubjectVM } from "../vm/session";
  import type { TimelineLayout } from "./layout";

  interface Props {
    subjects: TimelineSubjectVM[];
    layout: TimelineLayout;
    subjectLabels: string[];
    topicLabels: string[][];
    /** Where the green line ends (null = nothing started). */
    progressY: number | null;
  }

  let { subjects, layout, subjectLabels, topicLabels, progressY }: Props = $props();

  /** Text boxes are 24 px high; this puts the middle of the cap height on the row's y. */
  const TEXT_TOP = -12;
</script>

<div class="track" style:top="{layout.trackTop}px" style:height="{layout.trackBottom - layout.trackTop}px"></div>
{#if progressY !== null}
  <div class="progress" style:top="{layout.trackTop}px" style:height="{progressY - layout.trackTop}px"></div>
{/if}

{#each layout.rows as row (`${row.subject}:${row.topic}`)}
  {@const subject = subjects[row.subject]}
  {#if row.kind === "subject"}
    <div class="dot {row.state}" style:top="{row.y - 10.5}px"></div>
    <p class="row subject" style:top="{row.y + TEXT_TOP}px">
      <span class="name">{subject.name}</span>{` · ${subjectLabels[row.subject]}`}
    </p>
  {:else}
    <p class="row topic {row.state}" style:top="{row.y + TEXT_TOP}px">
      {subject.topics[row.topic].name} · {topicLabels[row.subject][row.topic]}
    </p>
  {/if}
{/each}

<style>
  .track {
    position: absolute;
    left: 69px;
    width: 1px;
    background: repeating-linear-gradient(to bottom, var(--su-card-border) 0 2px, transparent 2px 4px);
  }

  .progress {
    position: absolute;
    left: 68px;
    width: 3px;
    background: var(--su-accent);
  }

  .dot {
    position: absolute;
    left: 59px;
    width: 21px;
    height: 21px;
    border-radius: 50%;
    background: var(--su-accent);
  }

  .dot.pending {
    background: var(--su-bg);
    border: 1px solid var(--su-card-border);
  }

  .row {
    position: absolute;
    left: 95px;
    height: 24px;
    font-size: 20px;
    line-height: 24px;
    font-weight: 300;
    white-space: nowrap;
    color: #797979;
  }

  .name {
    font-weight: 700;
    color: #ffffff;
  }

  /* The running topic: where you are (the green line shows the subject's time, see layout.ts). */
  .row.topic.active {
    color: #ffffff;
    font-weight: 500;
  }
</style>
