import { useTaskFields } from "@/features/tasks/use-task-fields"
import type { TaskPageData } from "@/features/shared/page-data"
import * as TaskDateSelector from "@/components/data-selectors/task-date-selector"
import {
  Card,
  CardAction,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { api } from "@/convex/_generated/api"
import { TaskInlineIndicators } from "@/features/subtasks/task-inline-indicators"
import { useMutation } from "convex/react"
import { CornerDownRightIcon } from "lucide-react"
import { Streamdown } from "streamdown"
import { Badge } from "@/components/ui/badge"
import { EditDetailsFormDialog } from "@/features/shared/edit-details-form-dialog"
import { ObjectWatchButton } from "@/features/subscriptions/object-watch-button"
import DynamicActionButton from "./dynamic-action-button"
import { RouterButton } from "@/components/ui/router-button"
import { PHASE_COLOR_CLASSES } from "@/components/data-selectors/phase-meta"
import { TaskWorkbenchLinks } from "@/plugins/workbenches"
import { TaskRemindersDialog } from "@/features/tasks/components/task-reminders"

function ParentLink({ parent }: { parent: TaskPageData["parent"] }) {
  if (!parent) return null

  if (parent.type === "phases") {
    const { root } = parent

    return (
      <>
        <CornerDownRightIcon className="size-4" />
        <RouterButton
          to={
            root.type === "competitions" ? `/competitions/$id` : `/projects/$id`
          }
          params={{ id: root.id }}
          variant="outline"
          size="sm"
        >
          <span className="truncate">{root.name}</span>
          <Badge variant="outline" className="ml-2 gap-1.25">
            <span
              className={`size-2 rounded-full ${PHASE_COLOR_CLASSES[parent.color]}`}
              aria-hidden="true"
            />
            {parent.name}
          </Badge>
        </RouterButton>
      </>
    )
  }

  return (
    <>
      <CornerDownRightIcon className="size-4" />
      <RouterButton
        to={`/tasks/$id`}
        params={{ id: parent._id }}
        variant="outline"
        size="sm"
      >
        {parent.name}
        <TaskInlineIndicators
          kind={parent.kind}
          progress={parent.progress}
          subtaskSummary={parent.subtaskSummary}
        />
      </RouterButton>
    </>
  )
}

export function TaskDetailsCard({
  taskDetails,
}: {
  taskDetails: TaskPageData
}) {
  const { dueDate } = useTaskFields(taskDetails)
  const updateDetails = useMutation(api.tasks.mutations.setTaskDetails)

  const { task, parent } = taskDetails
  const root = taskDetails.breadcrumbs[0]

  return (
    <Card className="col-span-full">
      <CardHeader>
        <CardTitle className="text-2xl">{task.name}</CardTitle>
        <div className="flex flex-wrap items-center gap-1 pt-1">
          <ParentLink parent={parent} />
          <TaskDateSelector.CompactButton {...dueDate} />
        </div>
        <CardAction>
          <EditDetailsFormDialog
            descriptionId="task-description"
            descriptionPlaceholder="Add the task description..."
            initialValue={task}
            nameId="task-name"
            title="Edit task details"
            triggerLabel="Edit task details"
            onSubmit={(value) => updateDetails({ id: task._id, ...value })}
          />
        </CardAction>
      </CardHeader>
      <CardContent divided className="border-t">
        <Streamdown>{task.description ?? "Enter a description..."}</Streamdown>
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
        <DynamicActionButton {...taskDetails} />
        <ObjectWatchButton
          isWatching={taskDetails.isWatching}
          object={{ type: "tasks", id: task._id }}
        />
        <TaskRemindersDialog taskId={task._id} />
        {root.type === "projects" ? (
          <TaskWorkbenchLinks projectId={root.id} taskId={task._id} />
        ) : null}
      </CardFooter>
    </Card>
  )
}
