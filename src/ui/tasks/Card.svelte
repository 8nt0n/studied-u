<!--
  Task card inside the dark 1000x1000 task square. Dark like the rest of the app and the HTML quizzes (--su-panel,
  white text; it was white like the quiz in TODO.png, too bright next to the black stage). Positioned in the
  square's own px: 50..950 x 84..800, so the toast (y 823+) never covers it.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { phoneLayout } from "../canvas-context";

  let { children, flush = false, dark = false }: { children: Snippet; flush?: boolean; dark?: boolean } = $props();
  const phone = phoneLayout();
</script>

<div class="su-task-card" class:flush class:dark class:phone={phone.on}>
  {@render children()}
</div>

<style>
  .su-task-card {
    position: absolute;
    left: 50px;
    top: 84px;
    width: 900px;
    height: 716px;
    box-sizing: border-box;
    padding: 36px 44px;
    overflow: hidden auto;
    border-radius: 16px;
    background: var(--su-panel);
    border: 2px solid var(--su-card-border);
    box-shadow: 0 8px 25px rgba(0, 0, 0, 0.15);
    color: var(--su-text);
    font-size: 24px;
    line-height: 1.4;
    display: flex;
    flex-direction: column;
    gap: 22px;
  }

  .flush {
    padding: 0;
    gap: 0;
  }

  .dark {
    padding: 28px 44px;
    gap: 18px;
    background: var(--su-panel);
    color: var(--su-text);
  }

  /* Phone stage (beta.7): the card fills the session's task area. */
  .su-task-card.phone {
    left: 12px;
    right: 12px;
    top: 0;
    bottom: 0;
    width: auto;
    height: auto;
    padding: 26px 24px;
    gap: 18px;
  }

  .su-task-card.phone.flush {
    padding: 0;
    gap: 0;
  }

  .su-task-card.phone.dark {
    padding: 22px 22px;
    gap: 14px;
  }
</style>
