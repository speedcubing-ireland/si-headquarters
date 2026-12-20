import { useConvex } from "convex/react"
import { toast } from "sonner"
import { api } from "@/convex/_generated/api"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import { unknownErrorMessage } from "@/convex/integrations/errorPayload"
import type { TaskStatusCommand } from "@/convex/tasks/status/validators"
import type { TaskViewTaskDetails } from "@/convex/tasks/view"

type TaskFields = Pick<
  TaskViewTaskDetails,
  "task" | "assignees" | "owner" | "labels" | "statusView"
>

async function save(change: Promise<null>) {
  try {
    await change
  } catch (error) {
    toast.error(unknownErrorMessage(error, { includeConvexError: true }))
  }
}

export function useTaskFields({
  task,
  assignees,
  owner,
  labels,
  statusView,
}: TaskFields) {
  const client = useConvex()
  const id = task._id
  const scope = { type: "tasks", id } as const
  const mutations = api.tasks.mutations
  return {
    status: {
      statusView,
      onChange: (status: TaskStatusCommand) => {
        void save(client.mutation(mutations.setTaskStatus, { id, status }))
      },
    },
    assignees: {
      assignees,
      scope,
      onChange: (assigneeIds: Doc<"tasks">["assigneeIds"]) => {
        void save(
          client.mutation(mutations.setTaskAssignees, { id, assigneeIds })
        )
      },
    },
    owner: {
      selectedOwner: owner,
      scope,
      onChange: (owner: Doc<"tasks">["owner"]) => {
        void save(client.mutation(mutations.setTaskOwner, { id, owner }))
      },
    },
    labels: {
      selectedLabels: labels,
      value: labels.map((label) => label._id),
      onChange: (labelIds: Id<"taskLabels">[]) => {
        void save(client.mutation(mutations.setTaskLabels, { id, labelIds }))
      },
    },
    dueDate: {
      value: task.dueDate,
      onChange: (dueDate: string | null) => {
        void save(client.mutation(mutations.setTaskDueDate, { id, dueDate }))
      },
    },
  }
}
