import { memo } from "react"
import { DeferredTask } from "@/features/tasks/components/deferred-task"
import { TaskRootLink } from "@/features/tasks/components/task-root-link"
import { TaskInlineDataRow } from "@/features/tasks/components/task-inline-data-row"
import { TASK_LIST_GRID_CLASS } from "@/features/list-views/components/list-board-columns"
import type { TaskBoardRow } from "@/convex/tasks/boardReader"
import { cn } from "@/lib/utils"

export const TaskRow = memo(function TaskRow({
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
      className="flex h-10 items-center truncate px-4 font-medium"
    >
      <TaskRowContent row={row} />
    </DeferredTask>
  )
})

function TaskRowContent({ row }: { row: TaskBoardRow }) {
  return (
    <div
      className={cn(
        "grid min-h-9 min-w-0 items-center gap-x-1 px-4 py-1.5",
        TASK_LIST_GRID_CLASS
      )}
    >
      <TaskRootLink root={row.root} className="mr-1 justify-self-start" />
      <TaskInlineDataRow row={row} />
    </div>
  )
}
