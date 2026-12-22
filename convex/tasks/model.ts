import {
  incomingBlockers,
  outgoingBlockers,
} from "@/convex/tasks/blockers/loader"
import type { WithoutSystemFields } from "convex/server"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { MutationCtx } from "@/convex/_generated/server"
import { scheduleNotificationEvent } from "@/convex/notifications/events"
import {
  concreteAssigneeIds,
  normalizeTaskAssigneeIds,
} from "@/convex/tasks/assignees"

export async function insertTask(
  ctx: MutationCtx,
  task: Omit<WithoutSystemFields<Doc<"tasks">>, "readIndexVersion">,
  actorId: Id<"users"> | null
) {
  const assigneeIds = normalizeTaskAssigneeIds(task.assigneeIds)
  const taskId = await ctx.db.insert("tasks", {
    ...task,
    assigneeIds,
    readIndexVersion: 1,
  })
  if (Array.isArray(assigneeIds)) {
    await insertAssignees(ctx, taskId, task.rootPhase.id, assigneeIds)
    if (actorId !== null)
      await scheduleNotificationEvent(ctx, {
        kind: "taskAssigned",
        taskId,
        actorId,
        previousAssigneeIds: null,
        nextAssigneeIds: assigneeIds,
      })
  }
  return taskId
}

export async function assignTask(
  ctx: MutationCtx,
  task: Doc<"tasks">,
  input: Doc<"tasks">["assigneeIds"],
  actorId: Id<"users">
) {
  const assigneeIds = normalizeTaskAssigneeIds(input)
  if (task.assigneeIds === assigneeIds) return
  const previous = concreteAssigneeIds(task.assigneeIds)
  const next = concreteAssigneeIds(assigneeIds)
  const previousSet = new Set(previous)
  if (
    previous.length &&
    previous.length === next.length &&
    next.every((id) => previousSet.has(id))
  )
    return

  await ctx.db.patch("tasks", task._id, { assigneeIds })
  if (!previous.length && !next.length) return
  const remaining = new Set(next)
  if (previous.length) {
    for (const row of await taskAssignments(ctx, task._id)) {
      if (!remaining.delete(row.userId))
        await ctx.db.delete("taskAssignees", row._id)
    }
  }
  await insertAssignees(ctx, task._id, task.rootPhase.id, remaining)
  await scheduleNotificationEvent(ctx, {
    kind: "taskAssigned",
    taskId: task._id,
    actorId,
    previousAssigneeIds: previous.length ? previous : null,
    nextAssigneeIds: next.length ? next : null,
  })
}

async function insertAssignees(
  ctx: MutationCtx,
  taskId: Id<"tasks">,
  phaseId: Id<"phases">,
  userIds: Iterable<Id<"users">>
) {
  for (const userId of userIds)
    await ctx.db.insert("taskAssignees", { taskId, userId, phaseId })
}

function taskAssignments(ctx: MutationCtx, taskId: Id<"tasks">) {
  return ctx.db
    .query("taskAssignees")
    .withIndex("by_taskId", (q) => q.eq("taskId", taskId))
    .collect()
}

export async function moveTaskRelations(
  ctx: MutationCtx,
  taskId: Id<"tasks">,
  phaseId: Id<"phases">
) {
  const [assignments, labels, reviewers, overrides, incoming, outgoing] =
    await Promise.all([
      taskAssignments(ctx, taskId),
      ctx.db
        .query("taskLabelAssignments")
        .withIndex("by_taskId_and_labelId", (q) => q.eq("taskId", taskId))
        .collect(),
      ctx.db
        .query("taskReviewers")
        .withIndex("by_taskId", (q) => q.eq("taskId", taskId))
        .collect(),
      ctx.db
        .query("taskReviewOverrides")
        .withIndex("by_taskId", (q) => q.eq("taskId", taskId))
        .collect(),
      incomingBlockers(ctx, taskId).collect(),
      outgoingBlockers(ctx, taskId).collect(),
    ])
  for (const row of assignments)
    await ctx.db.patch("taskAssignees", row._id, { phaseId })
  for (const row of labels)
    await ctx.db.patch("taskLabelAssignments", row._id, { phaseId })
  for (const row of reviewers)
    await ctx.db.patch("taskReviewers", row._id, { phaseId })
  for (const row of overrides)
    await ctx.db.patch("taskReviewOverrides", row._id, { phaseId })
  for (const row of incoming)
    await ctx.db.patch("taskBlockers", row._id, { blockedPhaseId: phaseId })
  for (const row of outgoing)
    await ctx.db.patch("taskBlockers", row._id, { blockingPhaseId: phaseId })
}
