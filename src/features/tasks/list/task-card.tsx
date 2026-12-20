import { useTaskFields } from "@/features/tasks/use-task-fields"
import { memo } from "react"
import { DeferredTask } from "@/features/tasks/components/deferred-task"
import { SELECTOR_ICON_BUTTON_HOVER_CLASS } from "@/components/data-selectors/selector-layout"
import * as TaskAssigneeSelector from "@/components/data-selectors/task-assignee-selector"
import * as TaskDateSelector from "@/components/data-selectors/task-date-selector"
import * as TaskLabelSelector from "@/components/data-selectors/task-label-selector"
import * as TaskOwnerSelector from "@/components/data-selectors/task-owner-selector"
import * as TaskStatusSelector from "@/components/data-selectors/task-status-selector"
import { Card } from "@/components/ui/card"
import { taskInlineIndicatorPropsFromRow } from "@/features/subtasks/task-inline-indicator-props"
import { TaskInlineIndicators } from "@/features/subtasks/task-inline-indicators"
import { TaskRootLink } from "@/features/tasks/components/task-root-link"
import type { TaskBoardRow } from "@/convex/tasks/boardReader"
import { Link } from "@tanstack/react-router"
import { CornerDownRightIcon } from "lucide-react"

function TaskContext({ row }: { row: TaskBoardRow }) {
  const { parent } = row
  const hasParent = parent !== null && parent.name.length > 0
  const hasSubtasks = row.statusView.progress.total > 0
  const hasBlockers = row.openBlockers.length > 0

  if (!hasParent && !hasSubtasks && !hasBlockers) return null

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      {hasParent ? (
        <Link
          to="/tasks/$id"
          params={{ id: parent.id }}
          title={parent.name}
          onClick={(event) => {
            event.stopPropagation()
          }}
          className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
        >
          <CornerDownRightIcon className="size-3 shrink-0" />
          <span className="truncate">{parent.name}</span>
        </Link>
      ) : null}
      <TaskInlineIndicators {...taskInlineIndicatorPropsFromRow(row)} />
    </div>
  )
}

function TaskCardControls({ row }: { row: TaskBoardRow }) {
  const fields = useTaskFields(row)

  return (
    <div className="flex items-center gap-1.5 border-t px-2 py-1.5">
      <div className="flex shrink-0 items-center gap-2">
        <TaskStatusSelector.IconButton
          {...fields.status}
          className={SELECTOR_ICON_BUTTON_HOVER_CLASS}
          iconProps={{ className: "size-5" }}
        />
        <TaskAssigneeSelector.IconButton
          {...fields.assignees}
          className={SELECTOR_ICON_BUTTON_HOVER_CLASS}
          avatarProps={{ className: "size-5", size: "default" }}
        />
      </div>
      <div className="h-5 w-px shrink-0 bg-border" />
      <div className="flex min-w-0 flex-1 items-center gap-0.5 text-muted-foreground">
        <TaskLabelSelector.CompactButton
          {...fields.labels}
          size="xs"
          variant="ghost"
          className="min-w-0"
        />
        <TaskDateSelector.CompactButton
          {...fields.dueDate}
          size="xs"
          variant="ghost"
          className="font-mono"
        />
        <span className="ml-auto flex min-w-6 shrink-0 items-center justify-start">
          <TaskOwnerSelector.IconButton
            {...fields.owner}
            className={SELECTOR_ICON_BUTTON_HOVER_CLASS}
            avatarProps={{ className: "size-4.5", size: "default" }}
          />
        </span>
      </div>
    </div>
  )
}

export const TaskCard = memo(function TaskCard({
  row,
  defer = false,
}: {
  row: TaskBoardRow
  defer?: boolean
}) {
  return (
    <DeferredTask
      defer={defer}
      row={row}
      className="block h-28 truncate rounded-xl border bg-card p-3 text-sm font-medium"
    >
      <TaskCardContent row={row} />
    </DeferredTask>
  )
})

function TaskCardContent({ row }: { row: TaskBoardRow }) {
  return (
    <Card
      size="sm"
      className="gap-0 py-0 ring-foreground/10 transition-shadow hover:shadow-md hover:ring-foreground/20"
    >
      <div className="flex flex-col gap-1.5 px-3 pt-2.5 pb-2.5">
        <div className="flex items-start justify-between gap-2">
          <Link
            to="/tasks/$id"
            params={{ id: row.task._id }}
            title={row.task.name}
            onClick={(event) => {
              event.stopPropagation()
            }}
            className="line-clamp-2 min-w-0 text-sm leading-snug font-medium text-foreground hover:underline"
          >
            {row.task.name}
          </Link>
          <TaskRootLink
            root={row.root}
            className="h-5 self-start px-1.5 text-[10px]"
          />
        </div>
        <TaskContext row={row} />
      </div>
      <TaskCardControls row={row} />
    </Card>
  )
}
