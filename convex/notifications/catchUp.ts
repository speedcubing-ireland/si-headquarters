import { v } from "convex/values"
import { organisationConfig } from "@/config/lib/organisation"
import { internal } from "@/convex/_generated/api"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import {
  internalMutation,
  internalQuery,
  type QueryCtx,
} from "@/convex/_generated/server"
import { summariseDraft } from "@/convex/notifications/catchUpFormat"
import {
  isConfiguredLocalTimeInWindow,
  localToday,
} from "@/convex/notifications/localTime"
import { isDiscordPaused, loadDiscordPause } from "@/convex/notifications/pause"
import {
  catchUpItem,
  notificationEvent,
  resolvedNotificationDraft,
  resolvedNotificationTarget,
  type NotificationEvent,
  type ResolvedNotificationDraft,
} from "@/convex/notifications/validators"
import { loadTaskRootDocs } from "@/convex/tasks/hierarchy"
import { isTerminalComplete } from "@/convex/tasks/status/rules"

/** No catch-up starts from this hour until the next morning. */
const CATCH_UP_WINDOW_END_HOUR = 20
const TARGETS_PER_RUN = 50
const TARGET_STAGGER_MS = 1000
const ITEMS_PER_BATCH = 100
/** How long to keep trying someone Discord refuses to deliver to. */
export const CATCH_UP_GIVE_UP_MS = 7 * 24 * 60 * 60 * 1000
const HELD_COUNT_LIMIT = 100

type ReadCtx = Pick<QueryCtx, "db">

function targetKey(target: ResolvedNotificationDraft["target"]): string {
  return target.kind === "discordUser"
    ? `u:${target.discordUserId}`
    : `c:${target.channelId}`
}

/** Who a message asks to do something, as opposed to keeps informed. */
function attentionUserIds(event: NotificationEvent): "all" | Id<"users">[] {
  switch (event.kind) {
    case "taskAwaitingReview":
    case "assignableTaskReady":
    case "taskDueSoon":
    case "taskNudge":
      return "all"
    case "taskAssigned": {
      const previous = new Set(event.previousAssigneeIds)
      return (event.nextAssigneeIds ?? []).filter((id) => !previous.has(id))
    }
    case "taskReviewersChanged":
      return event.change === "added" && event.reviewer.type === "users"
        ? [event.reviewer.id]
        : []
    case "commentAdded":
      return event.mentionedUserIds
    case "taskStatusChanged":
    case "taskApprovalOverridden":
    case "taskUnblocked":
    case "taskOverdue":
    case "ownerOverdueSummary":
    case "taskReminder":
    case "phaseChanged":
    case "competitionCancelled":
    case "wcaLinkBroken":
    case "updatePublished":
    case "sponsorSet":
      return []
  }
}

function eventTaskId(event: NotificationEvent): Id<"tasks"> | null {
  if ("taskId" in event) return event.taskId
  if (event.kind === "commentAdded" && event.target.type === "tasks") {
    return event.target.id
  }
  return null
}

/**
 * Keeps an event's messages for the catch-up if Discord is paused, and says
 * whether it is. Recipients and wording are stored as they stand now, so what
 * happens later in the pause cannot lose or change them.
 */
export const holdIfPaused = internalMutation({
  args: {
    event: notificationEvent,
    drafts: v.array(resolvedNotificationDraft),
  },
  returns: v.boolean(),
  handler: async (ctx, { event, drafts }) => {
    if (!(await isDiscordPaused(ctx))) return false
    // The scan reports everything still overdue on the first morning back, so
    // keeping these too would only repeat it with out-of-date figures.
    if (event.kind === "taskOverdue" || event.kind === "ownerOverdueSummary") {
      return true
    }

    const attention = attentionUserIds(event)
    const attentionDiscordIds =
      attention === "all"
        ? null
        : new Set(
            (
              await Promise.all(attention.map((id) => ctx.db.get("users", id)))
            ).map((user) => user?.discordUserId)
          )
    const now = Date.now()
    for (const draft of drafts) {
      await ctx.db.insert("heldDiscordMessages", {
        targetKey: targetKey(draft.target),
        target: draft.target,
        eventKind: event.kind,
        ...summariseDraft(event, draft),
        taskId: eventTaskId(event),
        needsAttention:
          attentionDiscordIds === null ||
          (draft.target.kind === "discordUser" &&
            attentionDiscordIds.has(draft.target.discordUserId)),
        occurredAt: now,
        firstFailedAt: null,
      })
    }
    return true
  },
})

/**
 * Ticks hourly. Starts a catch-up for everyone with held messages once no pause
 * is active and it is daytime, so it also picks up a pause ended early and
 * anything an earlier run could not deliver.
 */
export const queueCatchUps = internalMutation({
  args: { afterTargetKey: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    if (
      !isConfiguredLocalTimeInWindow(
        organisationConfig.regional.reminderHour,
        CATCH_UP_WINDOW_END_HOUR
      ) ||
      (await isDiscordPaused(ctx))
    ) {
      return null
    }

    let after = args.afterTargetKey ?? ""
    for (let index = 0; index < TARGETS_PER_RUN; index += 1) {
      const next = await ctx.db
        .query("heldDiscordMessages")
        .withIndex("by_targetKey", (q) => q.gt("targetKey", after))
        .first()
      if (next === null) return null
      after = next.targetKey
      await ctx.scheduler.runAfter(
        index * TARGET_STAGGER_MS,
        internal.notifications.dispatch.sendCatchUp,
        { targetKey: after, attempt: 0 }
      )
    }
    await ctx.scheduler.runAfter(
      TARGETS_PER_RUN * TARGET_STAGGER_MS,
      internal.notifications.catchUp.queueCatchUps,
      { afterTargetKey: after }
    )
    return null
  },
})

async function recipientIsDisabled(
  ctx: ReadCtx,
  target: ResolvedNotificationDraft["target"]
): Promise<boolean> {
  if (target.kind !== "discordUser") return false
  const user = await ctx.db
    .query("users")
    .withIndex("by_discordUserId", (q) =>
      q.eq("discordUserId", target.discordUserId)
    )
    .first()
  return user?.disabled === true
}

async function toCatchUpItem(ctx: ReadCtx, row: Doc<"heldDiscordMessages">) {
  const task =
    row.taskId === null ? null : await ctx.db.get("tasks", row.taskId)
  const taskState =
    row.taskId !== null && task === null
      ? ("deleted" as const)
      : task !== null && isTerminalComplete(task.status)
        ? task.status === "cancelled"
          ? ("cancelled" as const)
          : ("done" as const)
        : ("open" as const)
  return {
    id: row._id,
    label: row.label,
    subject: task?.name ?? row.subject,
    detail: row.detail,
    url: row.url,
    needsAttention: row.needsAttention,
    occurredAt: row.occurredAt,
    rootName: task === null ? null : (await loadTaskRootDocs(ctx, task)).name,
    dueDate: task?.dueDate ?? null,
    taskState,
  }
}

/** The next held messages for one target, or null when there is nothing to do. */
export const nextBatch = internalQuery({
  args: { targetKey: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      target: resolvedNotificationTarget,
      items: v.array(catchUpItem.extend({ id: v.id("heldDiscordMessages") })),
      pause: v.union(
        v.null(),
        v.object({ startDate: v.string(), endDate: v.string() })
      ),
      deliverable: v.boolean(),
    })
  ),
  handler: async (ctx, args) => {
    if (await isDiscordPaused(ctx)) return null
    const rows = await ctx.db
      .query("heldDiscordMessages")
      .withIndex("by_targetKey", (q) => q.eq("targetKey", args.targetKey))
      .take(ITEMS_PER_BATCH)
    if (rows.length === 0) return null

    const now = Date.now()
    const pause = await loadDiscordPause(ctx)
    const { target, firstFailedAt } = rows[0]
    return {
      target,
      items: await Promise.all(rows.map((row) => toCatchUpItem(ctx, row))),
      // A pause that has already been replaced by an upcoming one, or ended
      // early, no longer says when these messages were held.
      pause:
        pause !== null && pause.endDate < localToday(now)
          ? { startDate: pause.startDate, endDate: pause.endDate }
          : null,
      deliverable:
        !(await recipientIsDisabled(ctx, target)) &&
        (firstFailedAt === null || now - firstFailedAt < CATCH_UP_GIVE_UP_MS),
    }
  },
})

export const forget = internalMutation({
  args: { ids: v.array(v.id("heldDiscordMessages")) },
  returns: v.null(),
  handler: async (ctx, { ids }) => {
    for (const id of ids) {
      if ((await ctx.db.get("heldDiscordMessages", id)) !== null) {
        await ctx.db.delete("heldDiscordMessages", id)
      }
    }
    return null
  },
})

export const recordFailure = internalMutation({
  args: { ids: v.array(v.id("heldDiscordMessages")) },
  returns: v.null(),
  handler: async (ctx, { ids }) => {
    for (const id of ids) {
      const row = await ctx.db.get("heldDiscordMessages", id)
      if (row?.firstFailedAt === null) {
        await ctx.db.patch("heldDiscordMessages", id, {
          firstFailedAt: Date.now(),
        })
      }
    }
    return null
  },
})

/** How many messages are waiting, counted no further than `limit`. */
export async function countHeldMessages(ctx: ReadCtx) {
  const rows = await ctx.db
    .query("heldDiscordMessages")
    .take(HELD_COUNT_LIMIT + 1)
  return {
    count: Math.min(rows.length, HELD_COUNT_LIMIT),
    more: rows.length > HELD_COUNT_LIMIT,
  }
}
