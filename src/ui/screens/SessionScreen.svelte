<!--
  Session screen (TO-DO page, mockups TODO.png / TODO-notification.png, plan §6.6), driven by the core runner:
  timeline left, the running task in the 1000x1000 square, toast at ≤ 5 s (+30 s once, swipe hides), Skip, pause
  while hidden, resume of an unfinished session, Results at the end.
  Preview: the clock stands still unless --state run=1; --state task=<type> opens that task, toast=1 the 5-s state,
  results=1 the Results, ai=off the offline short-answer flow, fresh=1 a new run.
  Phone stage (beta.7, docs/beta7.md B3): header with "Pause · Home", a progress line instead of the timeline, the
  task in the area below, and a bottom bar with the controls or the feedback. Same parts as landscape (snippets).
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { phoneLayout } from "../canvas-context";
  import { getServices } from "../services";
  import { SessionController } from "../session/controller.svelte";
  import FeedbackBar from "../session/FeedbackBar.svelte";
  import { layoutTimeline, progressEnd } from "../session/layout";
  import { sessionTimeline } from "../session/live";
  import Results from "../session/Results.svelte";
  import SessionHeader from "../session/SessionHeader.svelte";
  import TaskControls from "../session/TaskControls.svelte";
  import TaskPanel from "../session/TaskPanel.svelte";
  import Timeline from "../session/Timeline.svelte";
  import TimeToast from "../session/TimeToast.svelte";
  import TaskView from "../tasks/TaskView.svelte";
  import type { ScreenProps } from "./types";

  let { params }: ScreenProps = $props();

  const services = getServices();
  const phone = phoneLayout();
  const live = $derived(services.platform !== "preview" || params.run === "1");
  let ctl = $state<SessionController | null>(null);
  let error = $state<string | null>(null);

  $effect(() => {
    const p = { ...params };
    let cancelled = false;
    ctl = null;
    services.session.open(p).then(
      (vm) => {
        if (!cancelled) ctl = new SessionController(services.session, vm);
      },
      (e) => (error = e instanceof Error ? e.message : String(e)),
    );
    return () => {
      cancelled = true;
    };
  });

  $effect(() => (ctl && live ? ctl.start() : undefined));

  const timeline = $derived(ctl ? sessionTimeline(ctl.state) : null);
  const layout = $derived(timeline ? layoutTimeline(timeline.subjects) : null);
  const progressY = $derived(layout && timeline ? progressEnd(layout, timeline.activeProgress) : null);
  const shown = $derived(ctl?.shown ?? null);
  const clock = $derived(ctl?.clock ?? null);
  const subjectName = $derived.by(() => {
    if (!ctl || !shown) return "";
    const item = ctl.state.plan.items[shown.index];
    return ctl.state.plan.subjects?.find((s) => s.id === item?.subject)?.name ?? "";
  });
  /** Phone progress line: the task's place in the plan (answered = counted). */
  const total = $derived(ctl?.state.plan.items.length ?? 0);
  const progress = $derived(total && shown ? Math.min(1, (shown.index + (ctl?.feedback ? 1 : 0)) / total) : 0);
</script>

{#snippet taskView(c: SessionController)}
  {#if c.shown}
    {#key `${c.state.session}:${c.shown.index}`}
      <TaskView task={c.shown.task} presented={c.shown.presented} result={c.feedback?.result ?? null} onanswer={c.answer} onbusy={c.setBusy} seed={c.state.session} />
    {/key}
  {/if}
{/snippet}

{#snippet controls(c: SessionController)}
  {#if c.clock && !c.feedback}
    <TaskControls
      secondsLeft={c.clock.secondsLeft}
      warning={c.clock.phase === "warning"}
      paused={c.state.paused}
      disabled={c.busy}
      onskip={c.skip}
      onflag={c.flag}
      taskKey={`${c.state.session}:${c.clock.index}`}
    />
  {/if}
  {#if c.feedback}
    <FeedbackBar
      verdict={c.feedback.verdict}
      result={c.feedback.result}
      onnext={c.next}
      onflag={c.flag}
      onflagopen={c.keepFeedback}
      flagged={c.flaggedFeedback === c.feedback.index}
    />
  {/if}
{/snippet}

{#snippet toast(c: SessionController)}
  {#if c.clock && !c.feedback && c.clock.toast}
    <TimeToast secondsLeft={c.clock.secondsLeft} onTopUp={c.extend} onDismiss={c.dismissToast} />
  {/if}
{/snippet}

{#snippet results(c: SessionController, r: NonNullable<SessionController["results"]>)}
  <Results results={r} onrepeatly={(choice) => services.session.offerRepeatly(r.repeatly!, choice)} onhome={() => services.navigate("home")} />
{/snippet}

<div class="session" class:phone={phone.on} data-su-session data-phase={clock?.phase ?? "idle"} data-seconds-left={clock?.secondsLeft ?? 0} data-task={shown?.task.type ?? ""}>
  {#if ctl && phone.on}
    <header class="p-head">
      <h1 class="p-title">{ctl.results ? tr("{title} done", { title: ctl.vm.title }) : ctl.vm.title}</h1>
      {#if !ctl.results}<button type="button" class="p-leave" onclick={() => services.navigate("home")}>{tr("Pause · Home")}</button>{/if}
    </header>
    {#if ctl.results}
      <div class="p-area">{@render results(ctl, ctl.results)}</div>
    {:else}
      <div class="p-progress">
        <p><span class="p-subject">{subjectName}</span>{#if shown}<span class="p-count">{shown.index + 1} / {total}</span>{/if}</p>
        <div class="p-bar"><span style:width="{progress * 100}%"></span></div>
      </div>
      <div class="p-area">
        {@render taskView(ctl)}
        {@render toast(ctl)}
      </div>
      <div class="p-bottom">{@render controls(ctl)}</div>
    {/if}
    {#if ctl.error}<p class="error">{ctl.error}</p>{/if}
  {:else if ctl}
    <SessionHeader title={ctl.results ? tr("{title} done", { title: ctl.vm.title }) : ctl.vm.title} quote={ctl.vm.quote} />
    {#if ctl.results}
      {@render results(ctl, ctl.results)}
    {:else}
      {#if timeline && layout}
        <Timeline subjects={timeline.subjects} {layout} subjectLabels={timeline.subjectLabels} topicLabels={timeline.topicLabels} {progressY} />
      {/if}
      <button type="button" class="leave" onclick={() => services.navigate("home")}>{tr("Pause · Home")}</button>
      <TaskPanel {subjectName}>
        {@render taskView(ctl)}
        {@render controls(ctl)}
        {@render toast(ctl)}
      </TaskPanel>
    {/if}
    {#if ctl.error}<p class="error">{ctl.error}</p>{/if}
  {:else if error}
    <!-- The session can't open (e.g. planned for another day): say why and offer the way back. -->
    {#if phone.on}
      <header class="p-head"><span></span><button type="button" class="p-leave" onclick={() => services.navigate("home")}>{tr("Home")}</button></header>
    {:else}
      <button type="button" class="leave" onclick={() => services.navigate("home")}>{tr("Home")}</button>
    {/if}
    <p class="error">{error}</p>
  {/if}
</div>

<style>
  .session {
    position: absolute;
    inset: 0;
  }

  .leave {
    position: absolute;
    left: 640px;
    top: 30px;
    height: 52px;
    padding: 0 20px;
    border: 1px solid var(--su-card-border);
    border-radius: 12px;
    font-size: 18px;
    font-weight: 600;
    color: var(--su-muted);
  }

  .error {
    position: absolute;
    left: 68px;
    bottom: 24px;
    font-size: 18px;
    color: var(--su-danger);
  }

  /* Phone stage (beta.7). */
  .session.phone {
    display: flex;
    flex-direction: column;
  }

  .phone .error {
    left: 20px;
    right: 20px;
    bottom: 136px;
  }

  .p-head {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    height: 92px;
    padding: 0 20px;
  }

  .p-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 42px;
    font-weight: 700;
    color: #ffffff;
  }

  .p-leave {
    flex: none;
    height: 52px;
    padding: 0 18px;
    border: 1px solid var(--su-card-border);
    border-radius: 12px;
    font-size: 18px;
    font-weight: 600;
    color: var(--su-muted);
  }

  .p-progress {
    flex: none;
    padding: 0 20px 16px;
  }

  .p-progress p {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 8px;
    font-size: 19px;
    color: var(--su-muted);
  }

  .p-subject {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 700;
    color: #ffffff;
  }

  .p-count {
    flex: none;
    font-variant-numeric: tabular-nums;
  }

  .p-bar {
    height: 8px;
    overflow: hidden;
    border-radius: 999px;
    background: #232323;
  }

  .p-bar span {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--su-accent);
    transition: width 0.3s;
  }

  .p-area {
    position: relative;
    flex: 1;
    min-height: 0;
  }

  .p-bottom {
    flex: none;
    box-sizing: border-box;
    height: 128px;
    padding: 14px 12px;
    display: flex;
    align-items: center;
  }
</style>
