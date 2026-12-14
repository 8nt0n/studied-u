<!--
  The conversation on Home (plan §8.1; no mockup, so it follows the app: plain text on the dark page, bordered cards like
  the template cards, the prompt box stays where it is). Sits above the prompt box, in the column of the prompt box.
  Nothing is drawn until the first message. Route param chat=1 shows the demo conversation (preview).
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { linkedPaths, parseChatText } from "../../core/chat/text";
  import { DEMO_CHAT } from "../fake/chat";
  import { getServices } from "../services";
  import RichText from "../tasks/RichText.svelte";
  import ActionButton from "../shared/ActionButton.svelte";
  import type { ChatCard, ChatEntry, ChatError, ChatProgress, Conversation } from "../vm/chat";
  import type { ChatTurnResult } from "../vm/chat";

  interface Props {
    demo?: string;
    onchatting: (on: boolean) => void;
    onbusy: (on: boolean) => void;
    onretry: (text: string) => void;
  }

  let { demo, onchatting, onbusy, onretry }: Props = $props();

  const services = getServices();
  const chatService = services.chat;

  let chat = $state<Conversation | null>(null);
  /** Shown until the stored conversation has the message. */
  let pending = $state<string | null>(null);
  let progress = $state<ChatProgress | null>(null);
  let notice = $state("");
  let log: HTMLDivElement | undefined = $state();

  const showing = $derived(!!chat || pending !== null);
  $effect(() => onchatting(showing));
  $effect(() => onbusy(progress !== null));

  const TOOL_LABELS: Record<string, string> = {
    search_notes: tr("Searching your notes"),
    read_note: tr("Reading a note"),
    get_standing: tr("Checking your standing"),
    get_overview: tr("Checking your plan"),
    list_events: tr("Checking the calendar"),
    create_event: tr("Adding to the calendar"),
    update_event: tr("Updating the calendar"),
    create_focus: tr("Creating the Focus"),
    replan_testprep: tr("Replanning the Test-Prep"),
  };
  const progressLabel = $derived(progress?.phase === "tool" ? (TOOL_LABELS[progress.tool] ?? tr("Working")) : tr("Thinking"));

  function scrollDown(): void {
    queueMicrotask(() => requestAnimationFrame(() => log?.scrollTo({ top: log.scrollHeight })));
  }

  async function finish(turn: Promise<ChatTurnResult | null>, text?: string): Promise<void> {
    progress ??= { phase: "thinking" };
    try {
      const r = await turn;
      if (r?.stale) return;
      if (!r) {
        // Another turn is still at work: nothing was sent, the text goes back into the box.
        pending = null;
        if (text) onretry(text);
        return;
      }
      chat = r.chat;
      pending = null;
      if (r.navigate) services.navigate(r.navigate.route as Parameters<typeof services.navigate>[0], r.navigate.params ?? {});
    } catch (e) {
      console.error("[studied-u] chat turn failed", e);
      notice = tr("Something went wrong. Your message was not answered.");
      pending = null;
    }
    progress = null;
    scrollDown();
  }

  $effect(() => {
    if (demo) {
      chat = structuredClone(DEMO_CHAT);
      scrollDown();
      return;
    }
    let cancelled = false;
    void chatService.load().then((c) => {
      if (cancelled) return;
      chat = c;
      scrollDown();
      const running = chatService.running();
      if (running) void finish(running);
    });
    return () => {
      cancelled = true;
    };
  });

  export function send(text: string): void {
    notice = "";
    pending = text;
    progress = { phase: "thinking" };
    scrollDown();
    void finish(
      chatService.send(text, (p) => {
        progress = p;
      }),
      text,
    );
  }

  async function newChat(): Promise<void> {
    await chatService.newChat();
    chat = null;
    pending = null;
    progress = null;
    notice = "";
  }

  async function openSource(path: string): Promise<void> {
    notice = (await chatService.openSource(path)) ? "" : tr("Note not found: {path}", { path });
  }

  async function answerDelete(entry: number, card: number, yes: boolean): Promise<void> {
    if (demo) return;
    chat = yes ? await chatService.confirmDelete(entry, card) : await chatService.keepEvent(entry, card);
  }

  function open(c: ChatCard): void {
    if (c.kind === "event" || c.kind === "testprep") services.navigate("calendar", { event: c.eventId, day: c.day });
    else if (c.kind === "focus" && c.runId) services.navigate("session", { id: c.runId });
    else if (c.kind === "view") services.navigate(c.route as Parameters<typeof services.navigate>[0], c.params ?? {});
  }

  const VERBS = { created: tr("Created"), updated: tr("Updated"), opened: tr("Opened") } as const;

  function cardText(c: ChatCard): string {
    switch (c.kind) {
      case "event":
        return tr("{0} {title} on {label}", { "0": VERBS[c.verb], title: c.title, label: c.label });
      case "focus":
        return tr("Focus on {title}: {label}", { title: c.title, label: c.label });
      case "testprep":
        return tr("{title}: {label}", { title: c.title, label: c.label });
      case "view":
        return tr("Opened {title}", { title: c.title });
      case "delete":
        return c.state === "pending"
          ? tr("Delete {title} on {label}?", { title: c.title, label: c.label })
          : c.state === "deleted"
            ? tr("Deleted {title} (moved to the trash)", { title: c.title })
            : c.state === "kept"
              ? tr("Kept {title}", { title: c.title })
              : tr("Could not delete {title}", { title: c.title });
    }
  }

  function canOpen(c: ChatCard): boolean {
    return c.kind === "event" || c.kind === "testprep" || c.kind === "view" || (c.kind === "focus" && !!c.runId);
  }

  function lastUserText(before: number): string {
    for (let i = before; i >= 0; i--) {
      const e: ChatEntry | undefined = chat?.entries[i];
      if (e?.role === "user") return e.text;
    }
    return "";
  }

  /** Sources the answer did not link itself. */
  function unlinked(entry: Extract<ChatEntry, { role: "assistant" }>) {
    const linked = linkedPaths(entry.text);
    return entry.sources.filter((s) => !linked.includes(s.path));
  }

  const needsSettings = (e: ChatError): boolean => e.kind === "no-key" || e.kind === "needs-gemini";
</script>

{#if showing}
  <div class="chat">
    <div class="head">
      <button class="new-chat" onclick={newChat}>{tr("+ New chat")}</button>
      {#if notice}<span class="chat-notice">{notice}</span>{/if}
    </div>
    <div class="log" bind:this={log}>
      {#each chat?.entries ?? [] as entry, i (i)}
        {#if entry.role === "user"}
          <div class="bubble">{entry.text}</div>
        {:else}
          <div class="answer">
            {#each parseChatText(entry.text) as line, l (l)}
              <p class="line {line.type}">
                {#each line.spans as s, n (n)}
                  {#if s.t === "link"}
                    <button class="src" onclick={() => openSource(s.path)}>{s.text}</button>
                  {:else if s.t === "bold"}
                    <strong>{s.text}</strong>
                  {:else if s.t === "code"}
                    <code>{s.text}</code>
                  {:else if s.t === "math"}
                    <RichText text={s.display ? `$$${s.tex}$$` : `$${s.tex}$`} />
                  {:else}
                    {s.text}
                  {/if}
                {/each}
              </p>
            {/each}
            {#each entry.cards as card, c (c)}
              <div class="action" class:gone={card.kind === "delete" && card.state !== "pending"}>
                <span class="what">{cardText(card)}</span>
                {#if card.kind === "delete" && card.state === "pending"}
                  <ActionButton variant="danger" onclick={() => answerDelete(i, c, true)}>{tr("Delete")}</ActionButton>
                  <ActionButton variant="ghost" onclick={() => answerDelete(i, c, false)}>{tr("Keep")}</ActionButton>
                {:else if canOpen(card)}
                  <ActionButton variant="ghost" onclick={() => open(card)}>{card.kind === "focus" ? tr("Start") : tr("Open")}</ActionButton>
                {/if}
              </div>
            {/each}
            {#if unlinked(entry).length}
              <div class="sources">
                {#each unlinked(entry) as s (s.path)}
                  <button class="chip" onclick={() => openSource(s.path)}>{s.title}</button>
                {/each}
              </div>
            {/if}
            {#if entry.unchecked}
              <p class="unchecked">{tr("This answer touches a topic on your trigger word list, and Gemini could not take it over. It is DeepSeek's answer, so check it.")}</p>
            {/if}
            {#if entry.error && entry.error.kind !== "stopped"}
              <div class="action failed">
                <span class="what">{entry.error.message}</span>
                {#if needsSettings(entry.error)}
                  <ActionButton variant="ghost" onclick={() => services.navigate("settings", { section: "ai" })}>{tr("Settings")}</ActionButton>
                {:else}
                  <ActionButton variant="ghost" onclick={() => onretry(lastUserText(i))}>{tr("Try again")}</ActionButton>
                {/if}
              </div>
            {/if}
          </div>
        {/if}
      {/each}
      {#if pending !== null}
        <div class="bubble">{pending}</div>
      {/if}
      {#if progress}
        <div class="thinking" role="status"><span class="dots"><i></i><i></i><i></i></span>{progressLabel}…</div>
      {/if}
    </div>
  </div>
{/if}

<style>
  .chat {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    pointer-events: auto;
    animation: su-chat-in 0.22s ease-out;
  }

  @keyframes su-chat-in {
    from {
      opacity: 0;
      transform: translateY(16px);
    }
  }

  .head {
    flex: none;
    height: 56px;
    display: flex;
    align-items: center;
    gap: 20px;
  }

  .new-chat {
    height: 46px;
    padding: 0 22px;
    border: 1px solid var(--su-card-border);
    border-radius: 10px;
    font-size: 20px;
    font-weight: 600;
    color: var(--su-text);
  }

  .new-chat:active {
    transform: scale(0.97);
  }

  .chat-notice {
    font-size: 18px;
    color: var(--su-muted);
  }

  .log {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    touch-action: pan-y;
    overscroll-behavior: contain;
    scrollbar-width: none;
    display: flex;
    flex-direction: column;
    gap: 22px;
    padding: 14px 0 20px;
  }

  .bubble {
    align-self: flex-end;
    max-width: 860px;
    padding: 14px 20px;
    border-radius: 10px;
    background: var(--su-panel);
    font-size: 22px;
    line-height: 30px;
    color: var(--su-text);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
  }

  .answer {
    max-width: 1140px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    font-size: 22px;
    line-height: 32px;
    color: var(--su-text);
    user-select: text;
  }

  .line.h {
    font-weight: 700;
  }

  .line.li {
    padding-left: 26px;
    position: relative;
  }

  .line.li::before {
    content: "•";
    position: absolute;
    left: 6px;
  }

  code {
    font-size: 19px;
    padding: 1px 6px;
    border-radius: 5px;
    background: var(--su-panel);
  }

  .src {
    display: inline;
    color: var(--su-accent);
    font: inherit;
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  .action {
    display: flex;
    align-items: center;
    gap: 14px;
    min-height: 72px;
    padding: 10px 14px 10px 22px;
    border: 1px solid var(--su-card-border);
    border-radius: 10px;
  }

  .action.gone {
    color: var(--su-muted);
  }

  .action.failed {
    border-color: var(--su-danger);
  }

  .what {
    flex: 1;
    min-width: 0;
    font-size: 20px;
    line-height: 26px;
    font-weight: 600;
  }

  .failed .what {
    font-weight: 400;
  }

  .sources {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  .chip {
    height: 44px;
    padding: 0 16px;
    border: 1px solid var(--su-card-border);
    border-radius: 22px;
    font-size: 17px;
    color: var(--su-accent);
    max-width: 480px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .unchecked {
    font-size: 18px;
    line-height: 24px;
    color: var(--su-muted);
  }

  .thinking {
    display: flex;
    align-items: center;
    gap: 14px;
    font-size: 20px;
    color: var(--su-muted);
  }

  .dots {
    display: inline-flex;
    gap: 6px;
  }

  .dots i {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--su-accent);
    animation: su-chat-dot 1.1s infinite ease-in-out;
  }

  .dots i:nth-child(2) {
    animation-delay: 0.15s;
  }

  .dots i:nth-child(3) {
    animation-delay: 0.3s;
  }

  @keyframes su-chat-dot {
    0%,
    100% {
      opacity: 0.3;
    }
    50% {
      opacity: 1;
    }
  }
</style>
