import type {
  TaskViewTaskDetails,
  TaskViewProgress,
  TaskViewSubtaskSummary,
} from "@/convex/tasks/view"
import type { TaskKind } from "@/convex/tasks/status/resolver"

export interface TaskInlineIndicatorProps {
  openBlockers?: string[]
  className?: string
  kind: TaskKind
  progress: TaskViewProgress
  subtaskSummary: TaskViewSubtaskSummary
}

export function taskInlineIndicatorPropsFromRow(
  row: TaskViewTaskDetails
): TaskInlineIndicatorProps {
  return {
    kind: row.task.kind,
    progress: row.statusView.progress,
    openBlockers: row.openBlockers,
    subtaskSummary: row.subtaskSummary,
  }
}

export function subtaskProgressText({ done, total }: TaskViewProgress) {
  return total === 0 ? null : `${String(done)}/${String(total)}`
}
