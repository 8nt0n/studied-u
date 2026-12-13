<!-- Picks the renderer for a task type (plan §4.1). Re-created per task by the session screen ({#key}). -->
<script lang="ts">
  import CalcTask from "./CalcTask.svelte";
  import ClozeTask from "./ClozeTask.svelte";
  import ExplainTask from "./ExplainTask.svelte";
  import FlashcardTask from "./FlashcardTask.svelte";
  import HtmlTask from "./HtmlTask.svelte";
  import LabelTask from "./LabelTask.svelte";
  import MatchTask from "./MatchTask.svelte";
  import McTask from "./McTask.svelte";
  import NumericTask from "./NumericTask.svelte";
  import OrderTask from "./OrderTask.svelte";
  import PodcastTask from "./PodcastTask.svelte";
  import ShortTask from "./ShortTask.svelte";
  import type { Task } from "../../core/model/task";
  import type { GradeResult, PresentedTask } from "../../core/tasks";
  import type { TaskAnswer } from "./model";

  interface Props {
    task: Task;
    presented: PresentedTask;
    result: GradeResult | null;
    onanswer: (answer: TaskAnswer) => void;
    onbusy?: (busy: boolean) => void;
    seed: string;
  }

  let { task, ...rest }: Props = $props();
</script>

{#if task.type === "flashcard"}<FlashcardTask {task} {...rest} />
{:else if task.type === "mc"}<McTask {task} {...rest} />
{:else if task.type === "cloze"}<ClozeTask {task} {...rest} />
{:else if task.type === "match"}<MatchTask {task} {...rest} />
{:else if task.type === "order"}<OrderTask {task} {...rest} />
{:else if task.type === "numeric"}<NumericTask {task} {...rest} />
{:else if task.type === "short"}<ShortTask {task} {...rest} />
{:else if task.type === "label"}<LabelTask {task} {...rest} />
{:else if task.type === "explain"}<ExplainTask {task} {...rest} />
{:else if task.type === "podcast"}<PodcastTask {task} {...rest} />
{:else if task.type === "html"}<HtmlTask {task} {...rest} />
{:else if task.type === "calc"}<CalcTask {task} {...rest} />
{/if}
