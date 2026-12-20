import {
  incomingBlockers,
  outgoingBlockers,
} from "@/convex/tasks/blockers/loader"
import { internal } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import type { MutationCtx } from "@/convex/_generated/server"
import type { NotificationEvent } from "@/convex/notifications/validators"
import { isTerminalComplete } from "@/convex/tasks/status/rules"
import type { TaskStatusMutationResult } from "@/convex/tasks/status/recompute"

const MAX_BLOCKER_EDGES_TO_CHECK = 100

export async function scheduleNotificationEvent(
  ctx: Pick<MutationCtx, "scheduler">,
  event: NotificationEvent
) {
  await ctx.scheduler.runAfter(
    0,
    internal.notifications.dispatch.dispatchEvent,
    {
      event,
    }
  )
}

async function taskHasOpenBlockers(
  ctx: MutationCtx,
  blockedTaskId: Id<"tasks">
) {
  const blockers = await incomingBlockers(ctx, blockedTaskId).take(
    MAX_BLOCKER_EDGES_TO_CHECK
  )
  const blockingTasks = await Promise.all(
    blockers.map((blocker) => ctx.db.get("tasks", blocker.blockingTaskId))
  )
  return blockingTasks.some(
    (task) => task !== null && !isTerminalComplete(task.status)
  )
}

async function scheduleTasksUnblockedByCompletedTask(
  ctx: MutationCtx,
  blockingTaskId: Id<"tasks">,
  actorId: Id<"users"> | null
) {
  const blockedEdges = await outgoingBlockers(ctx, blockingTaskId).take(
    MAX_BLOCKER_EDGES_TO_CHECK
  )

  for (const edge of blockedEdges)
    await scheduleTaskUnblockedIfReady(ctx, edge.blockedTaskId, actorId)
}

export async function scheduleTaskUnblockedIfReady(
  ctx: MutationCtx,
  blockedTaskId: Id<"tasks">,
  actorId: Id<"users"> | null
) {
  const blockedTask = await ctx.db.get("tasks", blockedTaskId)
  if (blockedTask === null || isTerminalComplete(blockedTask.status)) {
    return
  }
  if (await taskHasOpenBlockers(ctx, blockedTask._id)) {
    return
  }
  await scheduleNotificationEvent(ctx, {
    kind: "taskUnblocked",
    taskId: blockedTask._id,
    actorId,
  })
}

export async function scheduleTaskStatusNotifications(
  ctx: MutationCtx,
  result: TaskStatusMutationResult,
  actorId: Id<"users"> | null
) {
  for (const change of result.changedTasks) {
    if (change.before.status !== change.after.status) {
      await scheduleNotificationEvent(ctx, {
        kind: "taskStatusChanged",
        taskId: change.taskId,
        actorId,
        previousStatus: change.before.status,
        nextStatus: change.after.status,
      })
    }

    if (
      !isTerminalComplete(change.before.status) &&
      isTerminalComplete(change.after.status)
    ) {
      await scheduleTasksUnblockedByCompletedTask(ctx, change.taskId, actorId)
    }

    if (
      change.before.status !== "awaiting-review" &&
      change.after.status === "awaiting-review"
    ) {
      await scheduleNotificationEvent(ctx, {
        kind: "taskAwaitingReview",
        taskId: change.taskId,
        actorId,
      })
    }

    if (
      change.before.status === "backlog" &&
      change.after.status !== "backlog" &&
      change.assignable
    ) {
      await scheduleNotificationEvent(ctx, {
        kind: "assignableTaskReady",
        taskId: change.taskId,
        actorId,
      })
    }
  }
}
