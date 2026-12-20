import {
  insertTaskLabels,
  requireTaskLabels,
} from "@/convex/tasks/labels/model"
import { listDirectTasks } from "@/convex/tasks/readIndex"
import { assignTask, insertTask, moveTaskRelations } from "@/convex/tasks/model"
import { mutation } from "@/convex/_generated/server"
import { scheduleTaskStatusNotifications } from "@/convex/notifications/events"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { MutationCtx } from "@/convex/_generated/server"
import { taskKindType } from "@/convex/tasks/kind"
import {
  taskStatusCommandType,
  taskStatusType,
} from "@/convex/tasks/status/validators"
import {
  assigneesType,
  taskOwnerRef,
  taskParentRef,
  type TaskParentRef,
} from "@/convex/tasks/validators"
import { isClaimableAssigneeIds } from "@/convex/tasks/assignees"
import {
  activatePhaseBacklogTasks,
  reopenTaskStatus,
  requestTaskStatusChange,
  recomputeRelatedTaskStatuses,
  setTaskKindAndRecompute,
} from "@/convex/tasks/status/recompute"
import {
  requireTaskCreationParentAccess,
  requireTaskManageAccess,
} from "@/convex/tasks/access"
import { requireTaskManagement } from "@/convex/permissions/principal"
import {
  deriveTaskRootContextFromParent,
  getNextTaskOrder,
  type TaskRootContext,
} from "@/convex/tasks/hierarchy"
import {
  type SubtaskViewOwner,
  subtaskViewOwner,
} from "@/convex/tasks/subtaskView"
import {
  collectTaskTreeForDeletion,
  executeTaskDeletion,
  prepareTaskDeletion,
} from "@/convex/tasks/deletion"
import {
  createDeletionBudget,
  requireDeletionHeadroom,
} from "@/convex/deletion/budget"
import { normalizeNullableText, objectRefKey } from "@/convex/utils"
import { v } from "convex/values"
import { generateNKeysBetween } from "fractional-indexing"

const MAX_TASK_TREE_MUTATION_SIZE = 200
const MAX_TASK_REORDER_ITEMS = 200
const MAX_TASK_REORDER_SECTIONS = 50

function parentsMatch(left: TaskParentRef, right: TaskParentRef) {
  return left.type === right.type && left.id === right.id
}

async function assertTaskCanMoveToParent(
  ctx: MutationCtx,
  taskId: Id<"tasks">,
  parent: TaskParentRef
) {
  if (parent.type !== "tasks") return
  let ancestorId: Id<"tasks"> = parent.id
  const visited = new Set<Id<"tasks">>()

  for (;;) {
    if (ancestorId === taskId) {
      throw new Error("Cannot move a task under itself or its descendants")
    }
    if (visited.has(ancestorId)) throw new Error("Task parent cycle detected")
    visited.add(ancestorId)

    const ancestor: Doc<"tasks"> | null = await ctx.db.get("tasks", ancestorId)
    if (ancestor?.parent.type !== "tasks") return
    ancestorId = ancestor.parent.id
  }
}

async function patchDescendantRootContext(
  ctx: MutationCtx,
  rootTaskId: Id<"tasks">,
  root: TaskRootContext,
  siblingsById: Map<Id<"tasks">, Doc<"tasks">>
) {
  const stack = [rootTaskId]
  const visited = new Set<Id<"tasks">>()

  while (stack.length > 0) {
    const taskId = stack.pop()
    if (taskId === undefined || visited.has(taskId)) continue
    visited.add(taskId)
    if (visited.size > MAX_TASK_TREE_MUTATION_SIZE) {
      throw new Error(
        `Task move would update more than ${String(
          MAX_TASK_TREE_MUTATION_SIZE
        )} tasks`
      )
    }

    const children = await listDirectTasks(ctx, { type: "tasks", id: taskId })
    for (const child of children) {
      await ctx.db.patch("tasks", child._id, root)
      if (child.rootPhase.id !== root.rootPhase.id) {
        await moveTaskRelations(ctx, child._id, root.rootPhase.id)
        // The same reorder can later move a child out of this subtree.
        if (siblingsById.has(child._id))
          siblingsById.set(child._id, { ...child, ...root })
      }
      stack.push(child._id)
    }
  }
}

function isCreationParentInScope(
  scope: SubtaskViewOwner,
  root: TaskRootContext["root"],
  parentTask: Doc<"tasks"> | null
) {
  if (scope.type === "tasks") {
    return parentTask?._id === scope.id || parentTask?.parent.id === scope.id
  }
  return (
    scope.id === root.id && (!parentTask || parentTask.parent.type === "phases")
  )
}

export const createTask = mutation({
  args: {
    name: v.string(),
    description: v.nullable(v.string()),
    parent: taskParentRef,
    scope: subtaskViewOwner,
    initialStatus: v.optional(taskStatusType),
    assigneeIds: assigneesType,
    owner: taskOwnerRef,
    dueDate: v.nullable(v.string()),
    labelIds: v.array(v.id("taskLabels")),
  },
  returns: v.id("tasks"),
  handler: async (ctx, args) => {
    const name = args.name.trim()
    if (name.length === 0) throw new Error("Task name is required")
    const { principal, parentTask, ...root } =
      await requireTaskCreationParentAccess(ctx, args.parent)

    if (!isCreationParentInScope(args.scope, root.root, parentTask)) {
      throw new Error("Task parent is not available in this view")
    }
    const [labelIds, order] = await Promise.all([
      requireTaskLabels(ctx, args.labelIds),
      getNextTaskOrder(ctx, args.parent),
    ])
    const description = normalizeNullableText(args.description)
    const status = args.initialStatus ?? "backlog"
    const taskId = await insertTask(
      ctx,
      {
        name,
        description,
        parent: args.parent,
        ...root,
        order,
        assigneeIds: args.assigneeIds,
        owner: args.owner,
        dueDate: args.dueDate,
        kind: "standard",
        status,
        statusIntent: { type: "manual", status },
      },
      principal.userId
    )

    await insertTaskLabels(ctx, taskId, root.rootPhase.id, labelIds)

    await scheduleTaskStatusNotifications(
      ctx,
      await recomputeRelatedTaskStatuses(ctx, taskId),
      principal.userId
    )

    return taskId
  },
})

export const setTaskDetails = mutation({
  args: {
    id: v.id("tasks"),
    name: v.string(),
    description: v.nullable(v.string()),
  },
  handler: async (ctx, args) => {
    await requireTaskManageAccess(ctx, args.id)
    const name = args.name.trim()
    if (name.length === 0) throw new Error("Task name is required")

    const description = normalizeNullableText(args.description)

    await ctx.db.patch("tasks", args.id, { name, description })
  },
})

export const setTaskStatus = mutation({
  args: {
    id: v.id("tasks"),
    status: taskStatusCommandType,
  },
  handler: async (ctx, args) => {
    const { principal } = await requireTaskManageAccess(ctx, args.id)
    const result = await requestTaskStatusChange(ctx, args.id, args.status)
    await scheduleTaskStatusNotifications(ctx, result, principal.userId)
  },
})

export const reopenTask = mutation({
  args: {
    id: v.id("tasks"),
  },
  handler: async (ctx, args) => {
    const { principal } = await requireTaskManageAccess(ctx, args.id)
    const result = await reopenTaskStatus(ctx, args.id)
    await scheduleTaskStatusNotifications(ctx, result, principal.userId)
  },
})

export const setTaskKind = mutation({
  args: {
    id: v.id("tasks"),
    kind: taskKindType,
  },
  handler: async (ctx, args) => {
    const { principal } = await requireTaskManageAccess(ctx, args.id)
    const result = await setTaskKindAndRecompute(ctx, args.id, args.kind)
    await scheduleTaskStatusNotifications(ctx, result, principal.userId)
  },
})

export const reorderTaskSections = mutation({
  args: {
    sections: v.array(
      v.object({
        parent: taskParentRef,
        taskIds: v.array(v.id("tasks")),
      })
    ),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    if (args.sections.length > MAX_TASK_REORDER_SECTIONS) {
      throw new Error(
        `Cannot reorder more than ${String(MAX_TASK_REORDER_SECTIONS)} sections`
      )
    }
    if (args.sections.length === 0) {
      await requireTaskManagement(ctx)
      return null
    }
    const { principal } = await requireTaskCreationParentAccess(
      ctx,
      args.sections[0].parent
    )

    const parentKeys = new Set<string>()
    const submittedTaskIds = new Set<Id<"tasks">>()
    let submittedTaskCount = 0

    for (const section of args.sections) {
      const key = objectRefKey(section.parent)
      if (parentKeys.has(key)) {
        throw new Error("Task reorder contains duplicate parents")
      }
      parentKeys.add(key)

      submittedTaskCount += section.taskIds.length
      if (submittedTaskCount > MAX_TASK_REORDER_ITEMS) {
        throw new Error(
          `Cannot reorder more than ${String(MAX_TASK_REORDER_ITEMS)} tasks`
        )
      }

      for (const taskId of section.taskIds) {
        if (submittedTaskIds.has(taskId)) {
          throw new Error("Task reorder contains duplicate tasks")
        }
        submittedTaskIds.add(taskId)
      }
    }

    await Promise.all(
      args.sections
        .slice(1)
        .map((section) => requireTaskCreationParentAccess(ctx, section.parent))
    )

    const siblingsById = new Map<Id<"tasks">, Doc<"tasks">>()
    const affectedParentTaskIds = new Set<Id<"tasks">>()

    const groups = await Promise.all(
      args.sections.map(({ parent }) => listDirectTasks(ctx, parent))
    )
    for (const siblings of groups) {
      for (const sibling of siblings) {
        if (siblingsById.has(sibling._id)) {
          throw new Error("Task list contains duplicate existing tasks")
        }
        siblingsById.set(sibling._id, sibling)
      }
    }

    if (siblingsById.size !== submittedTaskCount) {
      throw new Error("Task list changed. Refresh and try again.")
    }

    for (const section of args.sections) {
      if (section.parent.type === "tasks")
        affectedParentTaskIds.add(section.parent.id)
      const orderKeys =
        section.taskIds.length > 0
          ? generateNKeysBetween(null, null, section.taskIds.length)
          : []

      for (const [index, taskId] of section.taskIds.entries()) {
        const task = siblingsById.get(taskId)
        if (task === undefined) {
          throw new Error("Task does not belong to a reordered parent")
        }
        const order = orderKeys[index]
        if (parentsMatch(task.parent, section.parent)) {
          if (task.order !== order)
            await ctx.db.patch("tasks", taskId, { order })
          continue
        }
        await assertTaskCanMoveToParent(ctx, taskId, section.parent)
        const root = await deriveTaskRootContextFromParent(ctx, section.parent)
        await ctx.db.patch("tasks", taskId, {
          parent: section.parent,
          ...root,
          order,
        })
        if (task.rootPhase.id !== root.rootPhase.id) {
          await moveTaskRelations(ctx, task._id, root.rootPhase.id)
          await patchDescendantRootContext(ctx, taskId, root, siblingsById)
        }
      }
    }

    if (affectedParentTaskIds.size) {
      const result = await recomputeRelatedTaskStatuses(ctx, [
        ...affectedParentTaskIds,
      ])
      await scheduleTaskStatusNotifications(ctx, result, principal.userId)
    }

    return null
  },
})

export const deleteTask = mutation({
  args: {
    id: v.id("tasks"),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { principal, task } = await requireTaskManageAccess(ctx, args.id)

    const parentTaskId = task.parent.type === "tasks" ? task.parent.id : null
    const taskIds = await collectTaskTreeForDeletion(ctx, task._id)

    const budget = createDeletionBudget()
    const plan = await prepareTaskDeletion(ctx, taskIds, budget)
    await requireDeletionHeadroom(ctx, budget)
    await executeTaskDeletion(ctx, plan)

    if (parentTaskId !== null && !taskIds.includes(parentTaskId)) {
      const parent = await ctx.db.get("tasks", parentTaskId)
      if (parent !== null) {
        const result = await recomputeRelatedTaskStatuses(ctx, parentTaskId)
        await scheduleTaskStatusNotifications(ctx, result, principal.userId)
      }
    }

    return null
  },
})

export const activatePhaseTasks = mutation({
  args: {
    phaseId: v.id("phases"),
  },
  handler: async (ctx, args) => {
    const { principal } = await requireTaskCreationParentAccess(ctx, {
      type: "phases",
      id: args.phaseId,
    })
    const result = await activatePhaseBacklogTasks(ctx, [args.phaseId])
    await scheduleTaskStatusNotifications(ctx, result, principal.userId)
    return null
  },
})

export const setTaskDueDate = mutation({
  args: {
    id: v.id("tasks"),
    dueDate: v.nullable(v.string()),
  },
  handler: async (ctx, args) => {
    await requireTaskManageAccess(ctx, args.id)
    await ctx.db.patch("tasks", args.id, { dueDate: args.dueDate })
  },
})

export const setTaskAssignees = mutation({
  args: {
    id: v.id("tasks"),
    assigneeIds: assigneesType,
  },
  handler: async (ctx, args) => {
    const { principal, task } = await requireTaskManageAccess(ctx, args.id)
    await assignTask(ctx, task, args.assigneeIds, principal.userId)
  },
})

export const claimTask = mutation({
  args: {
    id: v.id("tasks"),
  },
  handler: async (ctx, args) => {
    const { principal, task } = await requireTaskManageAccess(ctx, args.id)
    if (!isClaimableAssigneeIds(task.assigneeIds)) {
      throw new Error("Task is already assigned")
    }
    await assignTask(ctx, task, [principal.userId], principal.userId)
  },
})

export const setTaskOwner = mutation({
  args: {
    id: v.id("tasks"),
    owner: taskOwnerRef,
  },
  handler: async (ctx, args) => {
    await requireTaskManageAccess(ctx, args.id)
    await ctx.db.patch("tasks", args.id, { owner: args.owner })
  },
})

export const setTaskLabels = mutation({
  args: {
    id: v.id("tasks"),
    labelIds: v.array(v.id("taskLabels")),
  },
  handler: async (ctx, args) => {
    const { task } = await requireTaskManageAccess(ctx, args.id)
    const [remaining, existing] = await Promise.all([
      requireTaskLabels(ctx, args.labelIds),
      ctx.db
        .query("taskLabelAssignments")
        .withIndex("by_taskId_and_labelId", (q) => q.eq("taskId", args.id))
        .collect(),
    ])
    for (const row of existing) {
      if (!remaining.delete(row.labelId))
        await ctx.db.delete("taskLabelAssignments", row._id)
    }
    await insertTaskLabels(ctx, task._id, task.rootPhase.id, remaining)
  },
})
