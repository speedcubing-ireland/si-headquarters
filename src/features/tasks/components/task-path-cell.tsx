import type { useTaskFields } from "@/features/tasks/use-task-fields"
import {
  buildTaskPathCandidates,
  DEFAULT_TASK_PATH_FONT,
  getLabelCandidatesFromInput,
  selectTaskPathLayout,
  type TaskPathLayoutInput,
} from "@/components/data-views/task-path-layout"
import * as TaskLabelSelector from "@/components/data-selectors/task-label-selector"
import type { TaskInlineRow } from "@/convex/tasks/inlineRow"
import {
  subtaskProgressText,
  taskInlineIndicatorPropsFromRow,
} from "@/features/subtasks/task-inline-indicator-props"
import { TaskInlineIndicators } from "@/features/subtasks/task-inline-indicators"
import { useMeasuredElement } from "@/hooks/use-measured-element"
import { cn } from "@/lib/utils"
import { Link } from "@tanstack/react-router"
import { ChevronRightIcon } from "lucide-react"
import { useMemo, type ReactNode } from "react"

const TASK_PATH_CELL_TRAILING_PADDING_PX = 4

function TaskPathLink({
  taskId,
  title,
  className,
  children,
}: {
  taskId: string
  title: string
  className?: string
  children: ReactNode
}) {
  return (
    <Link
      to="/tasks/$id"
      params={{ id: taskId }}
      title={title}
      className={cn(
        "shrink-0 whitespace-nowrap hover:text-foreground hover:underline",
        className
      )}
      onClick={(event) => {
        event.stopPropagation()
      }}
    >
      {children}
    </Link>
  )
}

export function TaskPathCell({
  row,
  labelSelector,
}: {
  row: TaskInlineRow
  labelSelector: ReturnType<typeof useTaskFields>["labels"]
}) {
  const [rootRef, rootMeasurement] = useMeasuredElement(DEFAULT_TASK_PATH_FONT)
  const primaryLabel = row.labels.at(0)

  const pathInput = useMemo((): TaskPathLayoutInput => {
    return {
      taskTitle: row.task.name,
      subtaskTitle: row.parent?.name ?? "",
      subtaskIndicator: subtaskProgressText(row.statusView.progress),
      hasBlockIndicator: row.openBlockers.length > 0,
      labels: {
        count: row.labels.length,
        primaryName: primaryLabel?.name,
      },
      textFont: rootMeasurement.font,
      subtaskTitleId: row.parent?.id ?? null,
    }
  }, [
    primaryLabel?.name,
    rootMeasurement.font,
    row.openBlockers.length,
    row.labels.length,
    row.parent,
    row.statusView.progress,
    row.task.name,
  ])

  const pathCandidates = useMemo(
    () => buildTaskPathCandidates(pathInput),
    [pathInput]
  )

  const labelCandidates = useMemo(
    () => getLabelCandidatesFromInput(pathInput),
    [pathInput]
  )

  const layout = useMemo(
    () =>
      selectTaskPathLayout(
        pathCandidates,
        labelCandidates,
        Math.max(0, rootMeasurement.width - TASK_PATH_CELL_TRAILING_PADDING_PX)
      ),
    [labelCandidates, pathCandidates, rootMeasurement.width]
  )

  const showLabelTooltip =
    primaryLabel !== undefined &&
    (row.labels.length > 1 || layout.labelText !== primaryLabel.name)

  return (
    <div
      ref={rootRef}
      className="flex min-h-5 min-w-0 flex-1 items-center gap-2 overflow-hidden pr-1"
    >
      <div className="flex min-w-0 shrink-0 flex-nowrap items-center gap-1">
        {layout.taskText.length > 0 ? (
          <TaskPathLink
            taskId={row.task._id}
            title={row.task.name}
            className="font-medium text-foreground"
          >
            {layout.taskText}
          </TaskPathLink>
        ) : null}
        {layout.taskText.length > 0 &&
        layout.subtaskText.length > 0 &&
        row.parent !== null ? (
          <ChevronRightIcon className="size-4 shrink-0 self-center text-muted-foreground" />
        ) : null}
        {layout.subtaskText.length > 0 && row.parent !== null ? (
          <TaskPathLink
            taskId={row.parent.id}
            title={row.parent.name}
            className={cn(
              layout.taskText.length > 0
                ? "text-muted-foreground"
                : "font-medium text-foreground"
            )}
          >
            {layout.subtaskText}
          </TaskPathLink>
        ) : null}
        <TaskInlineIndicators {...taskInlineIndicatorPropsFromRow(row)} />
      </div>
      {primaryLabel !== undefined ? (
        <TaskLabelSelector.CompactButton
          {...labelSelector}
          displayText={layout.labelText}
          showSelectedLabelsTooltip={showLabelTooltip}
          variant="icon"
          size="default"
          className="ml-auto shrink-0 self-center"
        />
      ) : null}
    </div>
  )
}
