// Props every task renderer gets (TaskView.svelte picks the renderer by task type).
import type { Task, TaskType } from "../../core/model/task";
import type { GradeResult, PresentedTask } from "../../core/tasks";
import type { TaskAnswer } from "./model";

export interface RendererProps<T extends TaskType> {
  task: Extract<Task, { type: T }>;
  /** Shuffled display order (presentFor). */
  presented: PresentedTask;
  /** Set once the answer was graded: inputs lock and the right answers show. */
  result: GradeResult | null;
  onanswer: (answer: TaskAnswer) => void;
  /** true while the renderer waits (AI grading): the task clock stops meanwhile. */
  onbusy?: (busy: boolean) => void;
  /** Session id, for deterministic shuffles. */
  seed: string;
}
