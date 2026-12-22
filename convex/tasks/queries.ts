import { competitionOrProjectRef, type CommentTargetRef } from "@/convex/utils"
import { getNudgeEligibility } from "@/convex/notifications/nudge"
import { pendingRemindersForTask } from "@/convex/notifications/reminders"
import { isWatchingObject } from "@/convex/subscriptions/index"
import {
  requireScopedObjectForRead,
  requireScopedObjectForUpdate,
} from "@/convex/access/scopedObject"
import { query } from "@/convex/_generated/server"
import type { Doc } from "@/convex/_generated/dataModel"
import type { QueryCtx } from "@/convex/_generated/server"
import { listBlockerEdges } from "@/convex/tasks/blockers/loader"
import { loadTaskBlockers } from "@/convex/tasks/blockers/queries"
import { taskBlockersForTask } from "@/convex/tasks/blockers/validators"
import {
  type TaskAccess,
  canManageTaskWithRoots,
  requireTaskManageAccess,
  requireTaskReadAccess,
} from "@/convex/tasks/access"
import { taskFlowView, type TaskFlowView } from "@/convex/tasks/flowView"
import {
  buildTaskStatusView,
  buildSubtasksWithStatusViews,
  getParentTaskId,
  previewFlowReopenForStatusChange as previewStatusChangeFlowReopen,
  type TaskStatusLoader,
} from "@/convex/tasks/status/resolver"
import { taskStatusCommandType } from "@/convex/tasks/status/validators"
import { getProgress } from "@/convex/tasks/status/rules"
import {
  createTaskPageReader,
  getOwnerSubtaskView,
  getTaskSubtaskView,
  listCreationTargetsForScope,
  subtaskViewOwner,
  taskCreationTargets,
  taskSubtaskView,
} from "@/convex/tasks/subtaskView"
import { type TaskReader, toTaskViewSubtaskSummary } from "@/convex/tasks/view"
import { listAllApplicationTeamSummaries } from "@/convex/teams/model"
import { teamSummary } from "@/convex/teams/validators"
import { v } from "convex/values"

async function getTaskFlowView(
  task: Doc<"tasks">,
  reader: TaskReader
): Promise<TaskFlowView> {
  const stepsWithStatusViews = await buildSubtasksWithStatusViews(
    reader.loader,
    task
  )
  const currentStepIndex = stepsWithStatusViews.findIndex(
    (step) => step.statusView.isManuallyEditable
  )

  const steps = await Promise.all(
    stepsWithStatusViews.map(async (step) => {
      const childTaskViews = await buildSubtasksWithStatusViews(
        reader.loader,
        step.task
      )
      return {
        ...(await reader.hydrateTaskDetails(step, childTaskViews)),
        canReopen: step.statusView.availableActions.includes("reopen"),
      }
    })
  )

  return {
    parent: {
      taskId: task._id,
      currentStepIndex: currentStepIndex === -1 ? null : currentStepIndex,
    },
    steps,
  }
}

async function getTaskContext(
  ctx: QueryCtx,
  loader: TaskStatusLoader,
  access: TaskAccess
) {
  const { task } = access
  const parentTaskId = getParentTaskId(task)
  if (parentTaskId === null) {
    const [phase, statusView] = await Promise.all([
      ctx.db.get("phases", task.rootPhase.id),
      buildTaskStatusView(loader, task),
    ])
    return {
      statusView,
      parent: phase && {
        type: "phases" as const,
        name: phase.name,
        color: phase.color,
        root: taskRootLink(access),
      },
    }
  }

  const parentTask = await loader.getTask(parentTaskId)
  if (!parentTask) throw new Error("Parent not found")

  const parentSubtaskViews = await buildSubtasksWithStatusViews(
    loader,
    parentTask
  )

  const current = parentSubtaskViews.find((view) => view.task._id === task._id)
  if (!current) throw new Error("Task missing from parent")
  return {
    statusView: current.statusView,
    parent: {
      type: "tasks" as const,
      _id: parentTask._id,
      name: parentTask.name,
      kind: parentTask.kind,
      progress: getProgress(
        parentSubtaskViews.map((view) => view.statusView.effectiveStatus)
      ),
      subtaskSummary: toTaskViewSubtaskSummary(parentSubtaskViews),
    },
  }
}

function taskRootLink({ task, rootCompetition, rootProject }: TaskAccess) {
  const root = rootCompetition ?? rootProject
  if (!root) throw new Error("Missing task root")
  return { ...task.root, name: root.name }
}

async function getTaskBreadcrumbs(
  loader: TaskStatusLoader,
  access: TaskAccess
) {
  const { task } = access
  const chain: (CommentTargetRef & { name: string })[] = [
    {
      id: task._id,
      type: "tasks",
      name: task.name,
    },
  ]

  let parent = task.parent
  const visited = new Set([task._id])
  while (parent.type === "tasks") {
    if (visited.has(parent.id)) throw new Error("Task parent cycle detected")
    visited.add(parent.id)
    const parentDoc = await loader.getTask(parent.id)
    if (!parentDoc) throw new Error("Parent not found")
    chain.push({
      id: parentDoc._id,
      type: "tasks",
      name: parentDoc.name,
    })
    parent = parentDoc.parent
  }

  chain.push(taskRootLink(access))
  return chain.reverse()
}

export const listCreationTargets = query({
  args: {
    scope: subtaskViewOwner,
  },
  returns: taskCreationTargets,
  handler: async (ctx, args) => {
    return await listCreationTargetsForScope(ctx, args.scope)
  },
})

export const listAssignmentTeams = query({
  args: { scope: subtaskViewOwner },
  returns: v.array(teamSummary),
  handler: async (ctx, args) => {
    if (args.scope.type === "tasks") {
      await requireTaskManageAccess(ctx, args.scope.id)
    } else {
      await requireScopedObjectForUpdate(ctx, args.scope)
    }
    return await listAllApplicationTeamSummaries(ctx)
  },
})

async function getTaskHeader(ctx: QueryCtx, access: TaskAccess) {
  const { task } = access
  const reader = await createTaskPageReader(ctx, task, "header")
  const [reviewDetails, breadcrumbs, context, fields] = await Promise.all([
    reader.getReviewDetails(task._id),
    getTaskBreadcrumbs(reader.loader, access),
    getTaskContext(ctx, reader.loader, access),
    reader.getTaskFields(task),
  ])
  return {
    reviewDetails,
    breadcrumbs,
    ...context,
    ...fields,
    task: { ...fields.task, description: task.description },
  }
}

export const getPageRoot = query({
  args: { id: v.id("tasks") },
  handler: async (ctx, args) => {
    const access = await requireTaskReadAccess(ctx, args.id)
    const { task, principal } = access
    const [header, reminders, nudgeEligibility, isWatching, canDelete] =
      await Promise.all([
        getTaskHeader(ctx, access),
        pendingRemindersForTask(ctx, task._id, principal.userId),
        getNudgeEligibility(ctx, task, principal.userId),
        isWatchingObject(ctx, principal.userId, {
          type: "tasks",
          id: task._id,
        }),
        canManageTaskWithRoots(ctx, principal, access),
      ])
    return { ...header, reminders, nudgeEligibility, isWatching, canDelete }
  },
})

async function getTaskChildren(
  reader: TaskReader,
  task: Doc<"tasks">,
  today: string
) {
  if (task.kind === "flow")
    return {
      kind: task.kind,
      view: await getTaskFlowView(task, reader),
    } as const
  return {
    kind: task.kind,
    view: await getTaskSubtaskView(reader, task, today),
  } as const
}

export const getRelatedWork = query({
  args: { id: v.id("tasks"), today: v.string() },
  returns: v.object({
    blockers: taskBlockersForTask,
    children: v.union(
      v.object({ kind: v.literal("flow"), view: taskFlowView }),
      v.object({ kind: v.literal("standard"), view: taskSubtaskView })
    ),
  }),
  handler: async (ctx, args) => {
    const { task } = await requireTaskReadAccess(ctx, args.id)
    const [reader, edges] = await Promise.all([
      createTaskPageReader(ctx, task, "children"),
      listBlockerEdges(ctx, task._id),
    ])
    const [blockers, children] = await Promise.all([
      loadTaskBlockers(reader, edges),
      getTaskChildren(reader, task, args.today),
    ])
    return { blockers, children }
  },
})

export const getSubtaskView = query({
  args: {
    owner: competitionOrProjectRef,
    today: v.string(),
  },
  returns: taskSubtaskView,
  handler: async (ctx, args) => {
    const { doc } = await requireScopedObjectForRead(ctx, args.owner)
    return await getOwnerSubtaskView(ctx, args.owner, doc.phaseId, args.today)
  },
})

export const previewFlowReopenForStatusChange = query({
  args: {
    id: v.id("tasks"),
    status: taskStatusCommandType,
  },
  handler: async (ctx, args) => {
    const { task } = await requireTaskReadAccess(ctx, args.id)
    return await previewStatusChangeFlowReopen(ctx, task, args.status)
  },
})
