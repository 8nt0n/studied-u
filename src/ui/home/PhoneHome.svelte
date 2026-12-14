<!--
  Home on a portrait phone (beta.7, docs/beta7.md B2): the streak, today's sessions (Daily, Test Prep, …) as big
  buttons, tomorrow's and the next exams below. Same HomeVM and the same taps as the sidebar of the big Home; the
  rest of the app needs the tablet (landscape), where the canvas says so.
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { getServices } from "../services";
  import Emoji from "../shared/Emoji.svelte";
  import FeatherLogo from "../shared/FeatherLogo.svelte";
  import type { HomeVM, TodoItemVM } from "../vm/home";

  let { home }: { home: HomeVM } = $props();

  const services = getServices();
  const upcoming = $derived(home.sidebar.upcoming.slice(0, 3));

  function open(item: TodoItemVM): void {
    if (item.done) return;
    if (item.kind === "wrapup") services.navigate("wrapup", { day: item.sessionId.replace(/^wrapup-/, "") });
    else services.navigate("session", { id: item.sessionId });
  }
</script>

<div class="phone-home" data-su-phone-home>
  <header>
    <FeatherLogo width={72} />
    <div class="head">
      <h1>{home.title}</h1>
      <p class="quote">“{home.quote.text}” ~{home.quote.author}</p>
    </div>
  </header>

  <div class="streak">
    <Emoji name={home.sidebar.streak.icon} size={52} />
    <div>
      <p class="value">{home.sidebar.streak.valueLabel}</p>
      <p class="caption">{home.sidebar.streak.caption}</p>
    </div>
  </div>

  {#each home.sidebar.todos as day, d (day.date)}
    <section>
      <h2>{day.label} <span>{day.dateLabel}</span></h2>
      {#each day.items as item (item.id)}
        <button
          type="button"
          class="todo"
          class:done={item.done}
          class:main={d === 0 && item.kind === "daily" && !item.done}
          disabled={item.done || d > 0}
          onclick={() => open(item)}
        >
          <Emoji name={item.icon} size={48} />
          <span class="what">
            <span class="t">{item.title}</span>
            <span class="m">{tr("{minutes} min · {weekday}", { minutes: item.minutes, weekday: item.weekday })}</span>
          </span>
          <!-- Only today's sessions open ("planned for …; it opens on that day"). -->
          <span class="go">{item.done ? tr("✓ done") : d === 0 ? tr("Start ›") : ""}</span>
        </button>
      {:else}
        <p class="empty">{tr("Nothing planned.")}</p>
      {/each}
    </section>
  {:else}
    <!-- The real sidebar always has Today and Tomorrow; none = the first load is still running (slow on a cold start). -->
    <p class="empty">{tr("Loading today's sessions …")}</p>
  {/each}

  {#if upcoming.length}
    <section>
      <h2>{tr("Upcoming")}</h2>
      {#each upcoming as u (u.id)}
        <div class="exam">
          <span class="days">{u.daysLeft}</span>
          <span class="what">
            <span class="t">{u.title}</span>
            <span class="m">{u.weekday}, {u.dateLabel}{u.pack ? tr(" · quiz pack") : ""}</span>
          </span>
        </div>
      {/each}
    </section>
  {/if}

  <p class="hint">{tr("Calendar, stats and settings are made for the tablet (landscape).")}</p>
</div>

<style>
  .phone-home {
    position: absolute;
    inset: 0;
    box-sizing: border-box;
    overflow: hidden auto;
    padding: 34px 28px 40px;
    display: flex;
    flex-direction: column;
    gap: 28px;
    color: #ffffff;
  }

  header {
    display: flex;
    align-items: center;
    gap: 18px;
  }

  .head {
    min-width: 0;
  }

  h1 {
    font-size: 46px;
    line-height: 1.1;
    font-weight: 700;
  }

  .quote {
    margin-top: 6px;
    font-size: 17px;
    line-height: 1.3;
    font-weight: 300;
    color: #797979;
  }

  .streak {
    display: flex;
    align-items: center;
    gap: 18px;
    padding: 18px 22px;
    border: 1px solid var(--su-card-border);
    border-radius: 18px;
  }

  .value {
    font-size: 30px;
    font-weight: 700;
  }

  .caption {
    font-size: 17px;
    color: var(--su-muted);
  }

  section {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  h2 {
    font-size: 24px;
    font-weight: 700;
  }

  h2 span {
    margin-left: 8px;
    font-size: 18px;
    font-weight: 400;
    color: var(--su-muted);
  }

  .todo,
  .exam {
    display: flex;
    align-items: center;
    gap: 18px;
    min-height: 96px;
    box-sizing: border-box;
    padding: 12px 22px;
    border: 1px solid var(--su-card-border);
    border-radius: 16px;
    background: #0b0b0b;
    text-align: left;
    color: #ffffff;
  }

  .todo:active:not(:disabled) {
    opacity: 0.7;
  }

  .todo.main {
    border: 2px solid var(--su-accent);
  }

  .todo.done {
    opacity: 0.45;
  }

  .todo:disabled:not(.done) .t {
    color: #bdbdbd;
  }

  .what {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .t {
    font-size: 25px;
    font-weight: 700;
    line-height: 1.2;
  }

  .m {
    font-size: 17px;
    color: var(--su-muted);
  }

  .go {
    flex: none;
    font-size: 20px;
    font-weight: 700;
    color: var(--su-muted);
  }

  .main .go {
    padding: 10px 18px;
    border-radius: 12px;
    background: var(--su-accent);
    color: #000000;
  }

  .days {
    flex: none;
    width: 52px;
    height: 52px;
    border-radius: 12px;
    background: #bf30ea;
    font-size: 24px;
    font-weight: 700;
    line-height: 52px;
    text-align: center;
  }

  .empty {
    font-size: 18px;
    color: var(--su-muted);
  }

  .hint {
    margin-top: auto;
    font-size: 16px;
    text-align: center;
    color: var(--su-muted);
  }
</style>
