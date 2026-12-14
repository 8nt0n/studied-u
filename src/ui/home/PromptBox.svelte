<!--
  Prompt box at the bottom of Home (1333 x 157, mockup 322,885). A textarea with a mirror layer behind it that
  paints the [bracket] fields of a template as highlighted chips. Tab / Shift+Tab jump between fields, a tap
  inside a field selects the whole field so typing replaces it. Enter sends on a hardware keyboard with Ctrl/Cmd,
  the round button everywhere; `busy` holds sending back while the agent is at work.
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { fieldAt, findFields, nextField, segmentText } from "./template";

  interface Props {
    placeholder: string;
    onsend?: (text: string) => void;
    busy?: boolean;
  }

  let { placeholder, onsend, busy = false }: Props = $props();

  let value = $state("");
  let input: HTMLTextAreaElement | undefined = $state();
  let mirror: HTMLDivElement | undefined = $state();

  const fields = $derived(findFields(value));
  const segments = $derived(segmentText(value));

  function select(start: number, end: number): void {
    input?.focus();
    input?.setSelectionRange(start, end);
  }

  /** Called by the template cards: replace the text and select the first field. */
  export function fill(text: string): void {
    value = text;
    queueMicrotask(() => {
      const first = findFields(text)[0];
      if (first) select(first.start, first.end);
      else select(text.length, text.length);
    });
  }

  function onkeydown(event: KeyboardEvent): void {
    if (event.key === "Tab" && input) {
      const target = nextField(fields, { start: input.selectionStart, end: input.selectionEnd }, event.shiftKey);
      if (target) {
        event.preventDefault();
        select(target.start, target.end);
      }
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      send();
    }
  }

  /** A tap (no drag selection) inside a field selects the whole field. */
  function onpointerup(): void {
    queueMicrotask(() => {
      if (!input || input.selectionStart !== input.selectionEnd) return;
      const field = fieldAt(fields, input.selectionStart);
      if (field) select(field.start, field.end);
    });
  }

  function onscroll(): void {
    if (mirror && input) mirror.scrollTop = input.scrollTop;
  }

  function send(): void {
    const text = value.trim();
    if (!text || busy) return;
    value = "";
    onsend?.(text);
  }
</script>

<div class="prompt-box">
  <div class="mirror" bind:this={mirror} aria-hidden="true">
    {#each segments as seg, i (i)}{#if seg.field}<mark>{seg.text}</mark>{:else}{seg.text}{/if}{/each}&#8203;
  </div>
  <textarea
    bind:this={input}
    bind:value
    {placeholder}
    spellcheck="false"
    aria-label={placeholder}
    {onkeydown}
    {onpointerup}
    {onscroll}
  ></textarea>
  <button class="send" aria-label={tr("Send")} disabled={!value.trim() || busy} onclick={send}>
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
      <path d="M11 2.5 L20 12 H14.6 V19.5 H7.4 V12 H2 Z" fill="#ffffff" stroke="#ffffff" stroke-width="1.5" stroke-linejoin="round" />
    </svg>
  </button>
</div>

<style>
  .prompt-box {
    position: relative;
    width: 1333px;
    height: 157px;
    border: 1px solid var(--su-card-border);
    border-radius: 10px;
    background: var(--su-bg);
  }

  .mirror,
  textarea {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
    height: 100%;
    padding: 23px 90px 20px 27px;
    font-family: var(--su-font);
    font-size: 20px;
    line-height: 26px;
    letter-spacing: 0.01em;
    white-space: pre-wrap;
    overflow-wrap: break-word;
    overflow: hidden;
  }

  .mirror {
    color: transparent;
    pointer-events: none;
  }

  .mirror mark {
    color: transparent;
    background: rgba(0, 115, 247, 0.28);
    border-radius: 5px;
    box-shadow: 0 0 0 2px rgba(0, 115, 247, 0.28);
  }

  textarea {
    resize: none;
    background: transparent;
    color: var(--su-text);
    overflow-y: auto;
    caret-color: var(--su-text);
    scrollbar-width: none;
  }

  textarea::placeholder {
    color: #797979;
    opacity: 1;
  }

  .send {
    position: absolute;
    left: 1269px;
    top: 98px;
    width: 47px;
    height: 47px;
    border-radius: 50%;
    background: var(--su-panel);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .send:active:not(:disabled) {
    transform: scale(0.94);
  }
</style>
