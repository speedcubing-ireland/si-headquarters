import { useTaskFields } from "@/features/tasks/use-task-fields"
import {
  SELECTOR_ICON_BUTTON_HOVER_CLASS,
  SELECTOR_ICON_SLOT_CLASS,
} from "@/components/data-selectors/selector-layout"
import * as TaskAssigneeSelector from "@/components/data-selectors/task-assignee-selector"
import * as TaskDateSelector from "@/components/data-selectors/task-date-selector"
import * as TaskOwnerSelector from "@/components/data-selectors/task-owner-selector"
import * as TaskStatusSelector from "@/components/data-selectors/task-status-selector"
import { TaskPathCell } from "@/features/tasks/components/task-path-cell"
import type { TaskInlineRow } from "@/convex/tasks/inlineRow"

export function TaskInlineDataRow({ row }: { row: TaskInlineRow }) {
  const fields = useTaskFields(row)

  return (
    <>
      <div className={SELECTOR_ICON_SLOT_CLASS}>
        <TaskAssigneeSelector.IconButton
          {...fields.assignees}
          className={SELECTOR_ICON_BUTTON_HOVER_CLASS}
          avatarProps={{ className: "size-5", size: "default" }}
        />
      </div>
      <div className={SELECTOR_ICON_SLOT_CLASS}>
        <TaskStatusSelector.IconButton
          {...fields.status}
          className={SELECTOR_ICON_BUTTON_HOVER_CLASS}
          iconProps={{ className: "size-5" }}
        />
      </div>
      <div className="flex min-w-0 flex-1 items-center justify-self-stretch">
        <TaskPathCell row={row} labelSelector={fields.labels} />
      </div>
      <div className="flex shrink-0 items-center justify-end justify-self-end pr-1">
        <TaskDateSelector.InlineTextButton
          {...fields.dueDate}
          className="font-mono text-muted-foreground"
        />
      </div>
      <div className={SELECTOR_ICON_SLOT_CLASS}>
        <TaskOwnerSelector.IconButton
          {...fields.owner}
          className={SELECTOR_ICON_BUTTON_HOVER_CLASS}
          avatarProps={{ className: "size-5", size: "default" }}
        />
      </div>
    </>
  )
}
