import { mutation } from "@/convex/_generated/server"
import {
  scheduleNotificationEvent,
  scheduleTaskStatusNotifications,
} from "@/convex/notifications/events"
import {
  reviewerMatchesPrincipal,
  getTaskReviewer,
  insertTaskReviewers,
  getTaskReviewOverride,
} from "@/convex/tasks/reviews/reviewState"
import { taskReviewerRef } from "@/convex/tasks/reviews/validators"
import { recomputeRelatedTaskStatuses } from "@/convex/tasks/status/recompute"
import {
  canManageTaskWithRoots,
  requireTaskManageAccess,
  requireTaskReadAccess,
} from "@/convex/tasks/access"
import { getLinkedDiscordChannelTarget } from "@/convex/integrations/objectResources"
import { ConvexError, v } from "convex/values"

export const addReviewer = mutation({
  args: {
    taskId: v.id("tasks"),
    reviewer: taskReviewerRef,
  },
  handler: async (ctx, args) => {
    const { principal, task } = await requireTaskManageAccess(ctx, args.taskId)
    const existingReviewer = await getTaskReviewer(
      ctx,
      args.taskId,
      args.reviewer
    )
    if (existingReviewer) return

    await insertTaskReviewers(ctx, task._id, task.rootPhase.id, [args.reviewer])
    const result = await recomputeRelatedTaskStatuses(ctx, args.taskId)
    await scheduleTaskStatusNotifications(ctx, result, principal.userId)
    await scheduleNotificationEvent(ctx, {
      kind: "taskReviewersChanged",
      taskId: args.taskId,
      actorId: principal.userId,
      change: "added",
      reviewer: args.reviewer,
    })
  },
})

export const removeReviewer = mutation({
  args: {
    taskId: v.id("tasks"),
    reviewer: taskReviewerRef,
  },
  handler: async (ctx, args) => {
    const { principal } = await requireTaskManageAccess(ctx, args.taskId)
    const reviewer = await getTaskReviewer(ctx, args.taskId, args.reviewer)
    if (!reviewer) return

    await ctx.db.delete("taskReviewers", reviewer._id)
    const result = await recomputeRelatedTaskStatuses(ctx, args.taskId)
    await scheduleTaskStatusNotifications(ctx, result, principal.userId)
    await scheduleNotificationEvent(ctx, {
      kind: "taskReviewersChanged",
      taskId: args.taskId,
      actorId: principal.userId,
      change: "removed",
      reviewer: args.reviewer,
    })
  },
})

export const approveReviewer = mutation({
  args: {
    taskId: v.id("tasks"),
    reviewer: taskReviewerRef,
  },
  handler: async (ctx, args) => {
    const access = await requireTaskReadAccess(ctx, args.taskId)
    const { principal } = access
    const reviewer = await getTaskReviewer(ctx, args.taskId, args.reviewer)
    if (!reviewer) throw new Error("Task reviewer not found")

    const canApprove =
      reviewerMatchesPrincipal(
        args.reviewer,
        principal.userId,
        principal.teamIds
      ) || (await canManageTaskWithRoots(ctx, principal, access))
    if (!canApprove) {
      throw new Error("Only the designated reviewer can approve this task")
    }

    await ctx.db.patch("taskReviewers", reviewer._id, {
      approvedAt: Date.now(),
      approvedBy: principal.userId,
    })
    const result = await recomputeRelatedTaskStatuses(ctx, args.taskId)
    await scheduleTaskStatusNotifications(ctx, result, principal.userId)
  },
})

export const revokeReviewerApproval = mutation({
  args: {
    taskId: v.id("tasks"),
    reviewer: taskReviewerRef,
  },
  handler: async (ctx, args) => {
    const { principal } = await requireTaskManageAccess(ctx, args.taskId)
    const reviewer = await getTaskReviewer(ctx, args.taskId, args.reviewer)
    if (!reviewer) throw new Error("Task reviewer not found")

    await ctx.db.patch("taskReviewers", reviewer._id, {
      approvedAt: null,
      approvedBy: null,
    })
    const result = await recomputeRelatedTaskStatuses(ctx, args.taskId)
    await scheduleTaskStatusNotifications(ctx, result, principal.userId)
    await scheduleNotificationEvent(ctx, {
      kind: "taskAwaitingReview",
      taskId: args.taskId,
      actorId: principal.userId,
    })
  },
})

export const overrideApproval = mutation({
  args: {
    taskId: v.id("tasks"),
  },
  handler: async (ctx, args) => {
    const { principal, task } = await requireTaskManageAccess(ctx, args.taskId)

    if ((await getLinkedDiscordChannelTarget(ctx, task.root)) === null) {
      throw new ConvexError({
        code: "PRECONDITION_FAILED",
        message: `Link a Discord channel to this ${
          task.root.type === "projects" ? "project" : "competition"
        } before overriding approvals.`,
      })
    }

    const existingOverride = await getTaskReviewOverride(ctx, args.taskId)
    const override = {
      phaseId: task.rootPhase.id,
      taskId: args.taskId,
      overriddenAt: Date.now(),
      overriddenBy: principal.userId,
    }

    if (existingOverride) {
      await ctx.db.patch("taskReviewOverrides", existingOverride._id, override)
    } else {
      await ctx.db.insert("taskReviewOverrides", override)
    }
    const result = await recomputeRelatedTaskStatuses(ctx, args.taskId)
    await scheduleTaskStatusNotifications(ctx, result, principal.userId)
    await scheduleNotificationEvent(ctx, {
      kind: "taskApprovalOverridden",
      taskId: args.taskId,
      actorId: principal.userId,
    })
  },
})

export const removeApprovalOverride = mutation({
  args: {
    taskId: v.id("tasks"),
  },
  handler: async (ctx, args) => {
    const { principal } = await requireTaskManageAccess(ctx, args.taskId)
    const override = await getTaskReviewOverride(ctx, args.taskId)
    if (!override) return

    await ctx.db.delete("taskReviewOverrides", override._id)
    const result = await recomputeRelatedTaskStatuses(ctx, args.taskId)
    await scheduleTaskStatusNotifications(ctx, result, principal.userId)
    await scheduleNotificationEvent(ctx, {
      kind: "taskAwaitingReview",
      taskId: args.taskId,
      actorId: principal.userId,
    })
  },
})
