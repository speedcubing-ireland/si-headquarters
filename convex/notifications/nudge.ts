import { mutation, type QueryCtx } from "@/convex/_generated/server"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import { isDiscordPaused } from "@/convex/notifications/pause"
import { scheduleNotificationEvent } from "@/convex/notifications/events"
import { concreteAssigneeIds } from "@/convex/tasks/assignees"
import { requireTaskReadAccess } from "@/convex/tasks/access"
import { isTerminalComplete } from "@/convex/tasks/status/rules"
import { v } from "convex/values"

export const NUDGE_COOLDOWN_MS = 24 * 60 * 60 * 1000

async function nudgeRecipients(
  ctx: Pick<QueryCtx, "db">,
  task: Doc<"tasks">,
  actorId: Id<"users">,
  now: number
) {
  const assignees = new Set(concreteAssigneeIds(task.assigneeIds))
  if (!assignees.size) return "no_assignees" as const
  if (isTerminalComplete(task.status)) return "complete" as const
  assignees.delete(actorId)
  if (!assignees.size) return "claimed" as const
  const recipients = await Promise.all(
    [...assignees].map(async (assigneeId) => {
      const cooldown = await ctx.db
        .query("taskNudgeCooldowns")
        .withIndex("by_taskId_and_assigneeId", (q) =>
          q.eq("taskId", task._id).eq("assigneeId", assigneeId)
        )
        .unique()
      if (cooldown && cooldown.lastNudgedAt > now - NUDGE_COOLDOWN_MS)
        return null
      return { assigneeId, cooldownId: cooldown?._id }
    })
  )
  const eligible = recipients.filter((recipient) => recipient !== null)
  return eligible.length ? eligible : ("cooldown" as const)
}

export async function getNudgeEligibility(
  ctx: QueryCtx,
  task: Doc<"tasks">,
  userId: Id<"users">
) {
  const recipients = await nudgeRecipients(ctx, task, userId, Date.now())
  return typeof recipients === "string"
    ? ({ canNudge: false, reason: recipients } as const)
    : ({ canNudge: true, eligibleRecipientCount: recipients.length } as const)
}

export const nudgeTask = mutation({
  args: { taskId: v.id("tasks") },
  returns: v.object({ heldByPause: v.boolean() }),
  handler: async (ctx, { taskId }) => {
    const { principal, task } = await requireTaskReadAccess(ctx, taskId)
    const now = Date.now()
    const recipients = await nudgeRecipients(ctx, task, principal.userId, now)
    if (typeof recipients === "string") {
      if (isTerminalComplete(task.status))
        throw new Error("This task is already complete.")
      throw new Error("Nobody can be nudged for this task right now.")
    }
    await Promise.all(
      recipients.map(({ assigneeId, cooldownId }) =>
        cooldownId !== undefined
          ? ctx.db.patch("taskNudgeCooldowns", cooldownId, {
              lastNudgedAt: now,
            })
          : ctx.db.insert("taskNudgeCooldowns", {
              taskId,
              assigneeId,
              lastNudgedAt: now,
            })
      )
    )
    await scheduleNotificationEvent(ctx, {
      kind: "taskNudge",
      taskId,
      actorId: principal.userId,
      recipientIds: recipients.map(({ assigneeId }) => assigneeId),
    })
    return { heldByPause: await isDiscordPaused(ctx) }
  },
})
