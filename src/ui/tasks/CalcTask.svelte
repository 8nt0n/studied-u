<!--
  calc: a concrete calculation with your own working (plan §15.6). Working field + LaTeX key bar + live preview,
  result fields (checked by machine, also offline), hint ladder (each hint lowers the best score by 25 points),
  Check → AI grade: score from the reference steps, the first mistake marked in your working, "Show solution".
  Offline / no key: the reference shows and you rate yourself; hints and wrong results cap the buttons.
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { onDestroy, tick } from "svelte";
  import { checkFinals } from "../../core/calc/finals";
  import { FINAL_WRONG_CAP, capButton, findExcerpt, hintCap, type CalcGrade } from "../../core/calc/grade";
  import type { Rating } from "../../core/model/log";
  import { phoneLayout } from "../canvas-context";
  import { getServices } from "../services";
  import { CALC_KEYS, STEP_MARK, STEP_TEXT, capNotes, insertKey, markedSegments, maxButtonNote, previewLine, type CalcKey } from "./calc";
  import Card from "./Card.svelte";
  import RichText from "./RichText.svelte";
  import SubmitButton from "./SubmitButton.svelte";
  import type { RendererProps } from "./types";

  let { task, result, onanswer, onbusy }: RendererProps<"calc"> = $props();

  const services = getServices();
  const phone = phoneLayout();
  const p = $derived(task.payload);

  let working = $state("");
  let fields = $state<string[]>([]);
  let hints = $state(0);
  let checking = $state(false);
  let grade = $state<CalcGrade | null>(null);
  let showSolution = $state(false);
  // The task left the screen while the AI graded: its late grade must not land on the next task.
  let gone = false;
  onDestroy(() => (gone = true));

  const typed = () => p.final.map((_, i) => fields[i] ?? "");
  const locked = $derived(checking || !!grade);

  // ---- key bar: inserts into the working or the result field that had the focus last
  let area: HTMLTextAreaElement | undefined = $state();
  let target: HTMLTextAreaElement | HTMLInputElement | null = null;
  const remember = (e: FocusEvent) => (target = e.currentTarget as HTMLTextAreaElement | HTMLInputElement);

  async function press(key: CalcKey, e: PointerEvent) {
    // Keep the focus (and the soft keyboard) in the field.
    e.preventDefault();
    const el = target ?? area;
    if (!el || el.disabled) return;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    const r = insertKey(el.value, start, end, key);
    if (el === area) working = r.value;
    else fields[Number(el.dataset.index)] = r.value;
    await tick();
    el.focus();
    el.setSelectionRange(r.caret, r.caret);
  }

  // ---- live preview, a moment after typing stops
  let preview = $state("");
  $effect(() => {
    const w = working;
    const id = setTimeout(() => (preview = w), 250);
    return () => clearTimeout(id);
  });
  const previewLines = $derived(preview.split("\n").filter((l) => l.trim()).map(previewLine));

  // ---- grading
  async function check() {
    checking = true;
    onbusy?.(true);
    const input = { working, finals: typed(), hints };
    try {
      grade = await services.session.gradeCalc(p, task.statIds, input);
    } catch (e) {
      const finals = checkFinals(p.final, input.finals, p.variable);
      const cap = Math.min(hintCap(hints), finals.some((f) => f.state === "wrong") ? FINAL_WRONG_CAP : 1);
      grade = { ok: false, selfRating: true, finals, maxButton: capButton(cap), reason: String(e) };
    } finally {
      checking = false;
      onbusy?.(false);
    }
    if (gone) return;
    if (grade.ok) {
      const g = grade;
      onanswer({ graded: { score: g.score, parts: g.parts, items: g.steps.map((s) => s.verdict === "ok" || s.verdict === "other"), ...(g.firstError ? { mistake: g.firstError.category } : {}) } });
    }
  }

  const rate = (button: Rating) => onanswer({ response: { type: "calc", button } });

  const mark = $derived(grade?.ok && grade.firstError ? findExcerpt(working, grade.firstError.excerpt) : null);
  const segments = $derived(markedSegments(working, mark));
  const fieldClass = (i: number) => (grade ? (grade.finals[i]?.state ?? "") : "");
  const RATE = [
    [1, tr("Again")],
    [2, tr("Hard")],
    [3, tr("Good")],
    [4, tr("Easy")],
  ] as const;
</script>

<Card>
  <div class="question"><RichText text={p.question} /></div>

  {#if !grade}
    <div class="keys" role="toolbar" aria-label={tr("Math keys")}>
      {#each CALC_KEYS as key (key.label)}
        <button type="button" class="key" title={tr(key.title)} disabled={locked} onpointerdown={(e) => press(key, e)}>{key.label}</button>
      {/each}
    </div>
    <div class="work" class:phone={phone.on}>
      <textarea
        class="working"
        placeholder={tr("Your working, one step per line …")}
        spellcheck="false"
        autocomplete="off"
        disabled={locked}
        bind:this={area}
        bind:value={working}
        onfocus={remember}
      ></textarea>
      <div class="preview" aria-label={tr("Preview")}>
        {#each previewLines as line, i (i)}<p><RichText text={line} /></p>{:else}<p class="empty">{tr("Preview")}</p>{/each}
      </div>
    </div>
  {:else}
    {#if grade.ok}
      <div class="feedback">
        {#if grade.firstError}
          <p class="error"><span class="cat">{grade.firstError.category}</span> <RichText text={grade.firstError.explanation} /></p>
        {/if}
        <p><RichText text={grade.feedback} /></p>
        {#each capNotes(grade.caps, hints) as note (note)}<p class="note">{note}</p>{/each}
      </div>
    {/if}
    <pre class="mine">{#each segments as s, i (i)}{#if s.mark}<mark>{s.text}</mark>{:else}{s.text}{/if}{/each}{#if !working.trim()}{tr("(no working)")}{/if}</pre>
  {/if}

  <div class="finals">
    {#each p.final as f, i (i)}
      <label class="final {fieldClass(i)}">
        <span class="flabel"><RichText text={`$${f.label}$`} /> =</span>
        <input
          type="text"
          inputmode="text"
          autocomplete="off"
          spellcheck="false"
          placeholder={tr("Result")}
          data-index={i}
          disabled={locked}
          bind:value={fields[i]}
          onfocus={remember}
        />
        {#if f.unit}<span class="unit">{f.unit}</span>{/if}
        {#if grade}<span class="state">{grade.finals[i]?.state === "ok" ? "✓" : grade.finals[i]?.state === "wrong" ? "✗" : "?"}{grade.finals[i]?.note ? ` ${grade.finals[i]?.note}` : ""}</span>{/if}
      </label>
    {/each}
  </div>

  {#if hints > 0}
    <ol class="hints">
      {#each (p.hints ?? []).slice(0, hints) as h, i (i)}<li><RichText text={h} /></li>{/each}
    </ol>
  {/if}

  {#if !grade}
    <div class="actions">
      {#if p.hints?.length}
        <button type="button" class="hint-btn" disabled={locked || hints >= p.hints.length} onclick={() => hints++}>
          {tr("Hint {0}/{n} · −25 %", { "0": Math.min(hints + 1, p.hints.length), n: p.hints.length })}
        </button>
      {/if}
      <SubmitButton disabled={checking || (!working.trim() && !typed().some((x) => x.trim()))} onclick={check}>{checking ? tr("Checking …") : tr("Check")}</SubmitButton>
    </div>
  {:else if grade.ok}
    <div class="steps">
      <span class="label">{tr("Steps")}</span>
      {#each grade.steps as s, i (i)}<span class="chip {s.verdict}" title={STEP_TEXT[s.verdict]}>{i + 1} {STEP_MARK[s.verdict]}</span>{/each}
      <button type="button" class="hint-btn" onclick={() => (showSolution = !showSolution)}>{showSolution ? tr("Hide solution") : tr("Show solution")}</button>
    </div>
  {/if}

  {#if grade && (showSolution || !grade.ok)}
    <div class="solution">
      <p class="label">{tr("Solution")}</p>
      <ol>
        {#each p.steps as s, i (i)}
          <li class={grade.ok ? (grade.steps[i]?.verdict ?? "") : ""}>
            {#if grade.ok}<span class="m">{STEP_MARK[grade.steps[i]?.verdict ?? "missing"]}</span>{/if}
            <RichText text={s.text} /> <span class="pts">({s.points ?? 1} P)</span>
            {#if grade.ok && grade.steps[i]?.note}<span class="why">{grade.steps[i]?.note}</span>{/if}
          </li>
        {/each}
      </ol>
      <p class="answers">
        {#each p.final as f, i (i)}<span><RichText text={`$${f.label} = ${f.expr ?? String(f.value).replace(".", "{,}")}$`} />{f.unit ? ` ${f.unit}` : ""}</span>{/each}
      </p>
    </div>
  {/if}

  {#if grade && !grade.ok}
    <div class="feedback">
      <p class="label">{tr("How did you do?")}</p>
      {#if maxButtonNote(hints, grade.finals.some((f) => f.state === "wrong"))}<p class="note">{maxButtonNote(hints, grade.finals.some((f) => f.state === "wrong"))}</p>{/if}
      <div class="rate">
        {#each RATE as [r, label] (r)}
          <button type="button" class="rate-btn r{r}" disabled={!!result || r > grade.maxButton} onclick={() => rate(r)}>{label}</button>
        {/each}
      </div>
    </div>
  {/if}
</Card>

<style>
  .question {
    font-size: 24px;
    font-weight: 700;
    line-height: 1.35;
  }

  .keys {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin: -8px 0;
  }

  .key {
    min-width: 46px;
    height: 46px;
    padding: 0 6px;
    border-radius: 10px;
    border: 2px solid #464646;
    background: #151b23;
    font-size: 19px;
    color: #ffffff;
    touch-action: manipulation;
  }

  .key:active {
    border-color: #007bff;
    background: #0b2a52;
  }

  .work {
    display: flex;
    gap: 14px;
    flex: none;
    height: 220px;
  }

  .working {
    flex: 1;
    padding: 12px 16px;
    border: 2px solid #464646;
    border-radius: 14px;
    background: #151b23;
    font-family: "Consolas", "DejaVu Sans Mono", monospace;
    font-size: 19px;
    line-height: 1.45;
    color: #ffffff;
    resize: none;
  }

  .working:focus,
  .final input:focus {
    border-color: #007bff;
    outline: none;
  }

  .preview {
    flex: 1;
    overflow: hidden auto;
    padding: 10px 16px;
    border: 2px dashed #464646;
    border-radius: 14px;
    font-size: 20px;
    line-height: 1.4;
  }

  .preview p {
    margin: 0 0 6px;
  }

  .empty {
    color: #6e7681;
  }

  .mine {
    flex: none;
    max-height: 220px;
    overflow: auto;
    margin: 0;
    padding: 12px 16px;
    border-radius: 14px;
    background: #151b23;
    font-family: "Consolas", "DejaVu Sans Mono", monospace;
    font-size: 19px;
    line-height: 1.45;
    white-space: pre-wrap;
    word-break: break-word;
  }

  mark {
    background: #3d1214;
    color: #f47067;
    border-bottom: 3px solid #e5484d;
    border-radius: 3px;
  }

  .finals {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .final {
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: 22px;
  }

  .flabel {
    min-width: 90px;
    text-align: right;
  }

  .final input {
    width: 360px;
    height: 52px;
    padding: 0 16px;
    border: 2px solid #464646;
    border-radius: 12px;
    background: #151b23;
    font-size: 22px;
    color: #ffffff;
  }

  .final.ok input {
    border-color: #4bd36f;
    background: #0d3a1c;
  }

  .final.wrong input {
    border-color: #e5484d;
    background: #3d1214;
  }

  .unit,
  .state {
    color: #9a9a9a;
  }

  .final.ok .state {
    color: #4bd36f;
  }

  .final.wrong .state {
    color: #f47067;
  }

  .hints {
    margin: 0;
    padding: 10px 16px 10px 40px;
    border-radius: 12px;
    background: #3a2c0a;
    font-size: 20px;
  }

  .actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 16px;
  }

  .hint-btn {
    height: 52px;
    padding: 0 18px;
    border-radius: 12px;
    border: 2px solid #f39c12;
    background: #151b23;
    color: #f0a830;
    font-size: 19px;
    font-weight: 700;
  }

  .hint-btn:disabled {
    opacity: 0.4;
  }

  .feedback {
    padding: 14px 18px;
    border-radius: 14px;
    background: #151b23;
    font-size: 20px;
  }

  .feedback p {
    margin: 0 0 6px;
  }

  .error {
    color: #f47067;
  }

  .cat {
    display: inline-block;
    margin-right: 6px;
    padding: 0 10px;
    border-radius: 999px;
    background: #e74c3c;
    color: #ffffff;
    font-size: 16px;
    font-weight: 700;
  }

  .note {
    color: #9a9a9a;
    font-size: 17px;
  }

  .steps {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .chip {
    padding: 4px 12px;
    border-radius: 999px;
    background: #151b23;
    font-size: 19px;
    font-weight: 700;
  }

  .chip.ok,
  .chip.other,
  .solution li.ok .m,
  .solution li.other .m {
    color: #4bd36f;
  }

  .chip.wrong,
  .solution li.wrong .m {
    color: #f47067;
  }

  .chip.missing,
  .solution li.missing .m {
    color: #8b949e;
  }

  .steps .hint-btn {
    margin-left: auto;
  }

  .solution {
    padding: 12px 18px;
    border-radius: 14px;
    border: 2px solid #464646;
    font-size: 20px;
  }

  .solution ol {
    margin: 4px 0;
    padding-left: 28px;
  }

  .solution li {
    margin: 4px 0;
  }

  .m {
    font-weight: 700;
    margin-right: 6px;
  }

  .pts {
    color: #8b949e;
    font-size: 16px;
  }

  .why {
    display: block;
    color: #9a9a9a;
    font-size: 17px;
  }

  .answers {
    display: flex;
    flex-wrap: wrap;
    gap: 22px;
    margin: 6px 0 0;
  }

  .label {
    font-size: 15px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #9a9a9a;
  }

  .rate {
    display: flex;
    gap: 14px;
    margin-top: 10px;
  }

  .rate-btn {
    flex: 1;
    height: 64px;
    border-radius: 12px;
    font-size: 21px;
    font-weight: 700;
    color: #ffffff;
  }

  .rate-btn:disabled {
    opacity: 0.35;
  }

  .r1 {
    background: #e74c3c;
  }
  .r2 {
    background: #f39c12;
  }
  .r3 {
    background: #27ae60;
  }
  .r4 {
    background: #2e86de;
  }

  /* Phone stage (beta.7): working above its preview instead of side by side. */
  .work.phone {
    flex-direction: column;
    height: auto;
  }

  .work.phone .working {
    flex: none;
    height: 190px;
  }

  .work.phone .preview {
    flex: none;
    min-height: 90px;
    max-height: 190px;
  }
</style>
