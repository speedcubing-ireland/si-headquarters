import { query } from "@/convex/_generated/server"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import { tasksByRoot } from "@/convex/tasks/readIndex"
import { requireTaskManageAccess } from "@/convex/tasks/access"
import { listBlockerEdges } from "@/convex/tasks/blockers/loader"
import {
  potentialBlockerTask,
  type TaskBlockerView,
} from "@/convex/tasks/blockers/validators"
import { buildTaskStatusView } from "@/convex/tasks/status/resolver"
import { isTerminalComplete } from "@/convex/tasks/status/rules"
import type { TaskReader } from "@/convex/tasks/view"
import { v } from "convex/values"

async function hydrateBlockerView(
  reader: TaskReader,
  edge: Doc<"taskBlockers">,
  taskId: Id<"tasks">
): Promise<TaskBlockerView | null> {
  const task = await reader.loader.getTask(taskId)
  if (!task) return null

  const [assignee, statusView] = await Promise.all([
    reader.getPrimaryAssignee(task.assigneeIds),
    buildTaskStatusView(reader.loader, task),
  ])

  return {
    _id: edge._id,
    task: {
      _id: task._id,
      name: task.name,
      effectiveStatus: statusView.effectiveStatus,
      assignee,
    },
  }
}

export async function loadTaskBlockers(
  reader: TaskReader,
  { incoming, outgoing }: Awaited<ReturnType<typeof listBlockerEdges>>
) {
  const [blockingMe, blockedByMe] = await Promise.all([
    Promise.all(
      incoming.map((edge) =>
        hydrateBlockerView(reader, edge, edge.blockingTaskId)
      )
    ),
    Promise.all(
      outgoing.map((edge) =>
        hydrateBlockerView(reader, edge, edge.blockedTaskId)
      )
    ),
  ])

  return {
    blockingMe: blockingMe.filter(
      (view): view is TaskBlockerView =>
        view !== null && !isTerminalComplete(view.task.effectiveStatus)
    ),
    blockedByMe: blockedByMe.filter(
      (view): view is TaskBlockerView => view !== null
    ),
  }
}

export const listPotentialBlockers = query({
  args: {
    taskId: v.id("tasks"),
  },
  returns: v.array(potentialBlockerTask),
  handler: async (ctx, args) => {
    const { task } = await requireTaskManageAccess(ctx, args.taskId)

    const [tasks, { incoming, outgoing }] = await Promise.all([
      tasksByRoot(ctx, task.root).collect(),
      listBlockerEdges(ctx, task._id),
    ])
    const excludedIds = new Set<Id<"tasks">>([args.taskId])
    for (const edge of incoming) {
      excludedIds.add(edge.blockingTaskId)
    }
    for (const edge of outgoing) {
      excludedIds.add(edge.blockedTaskId)
    }

    return tasks
      .filter((candidate) => !excludedIds.has(candidate._id))
      .filter((candidate) => !isTerminalComplete(candidate.status))
      .map((candidate) => ({
        _id: candidate._id,
        name: candidate.name,
        kind: candidate.kind,
        status: candidate.status,
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
  },
})
