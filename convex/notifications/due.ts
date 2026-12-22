import { tasksByRoot } from "@/convex/tasks/readIndex"
import { internal } from "@/convex/_generated/api"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import { internalMutation } from "@/convex/_generated/server"
import type { MutationCtx } from "@/convex/_generated/server"
import { isCompetitionCancelled } from "@/convex/competitions/lifecycle"
import {
  localDateOffset,
  localToday,
  isConfiguredLocalTimeInWindow,
} from "@/convex/notifications/localTime"
import { isDiscordPaused } from "@/convex/notifications/pause"
import { scheduleNotificationEvent } from "@/convex/notifications/events"
import { discordOverdueSummaryMessageFields } from "@/convex/notifications/validators"
import { isTerminalComplete } from "@/convex/tasks/status/rules"
import { competitionOrProjectRef } from "@/convex/utils"
import { v, type Infer } from "convex/values"

const DAILY_SCAN_STATE_KEY = "daily"
const DUE_SOON_PAGE_SIZE = 100
const OVERDUE_TASK_PAGE_SIZE = 8
const SUMMARY_TASK_PREVIEW_LIMIT = 5
const SUMMARY_MESSAGE_CLEANUP_LIMIT = 20
const SCAN_WINDOW_START_HOUR = 8
const SCAN_WINDOW_END_HOUR = 10

const paginatedInInvocation = new WeakSet<MutationCtx>()
function markPaginate(ctx: MutationCtx, label: string) {
  if (paginatedInInvocation.has(ctx)) {
    throw new Error(
      `due scan ran a second paginated query (${label}) in one mutation; ` +
        `split it into a separate scheduled step ` +
        `(Convex allows one paginated query per function)`
    )
  }
  paginatedInInvocation.add(ctx)
}

const overdueScanStateValidator = v.object({
  nowMs: v.number(),
  ownerTable: v.union(v.literal("competitions"), v.literal("projects")),
  ownerCursor: v.union(v.string(), v.null()),
  owner: v.union(competitionOrProjectRef, v.null()),
  currentPhaseSortKey: v.union(v.string(), v.null()),
  taskCursor: v.union(v.string(), v.null()),
  summaryTaskIds: v.array(v.id("tasks")),
  overdueCount: v.number(),
})

type OverdueScanState = Infer<typeof overdueScanStateValidator>

async function scheduleSelectOverdueOwner(
  ctx: MutationCtx,
  state: OverdueScanState
) {
  await ctx.scheduler.runAfter(
    0,
    internal.notifications.due._selectOverdueOwner,
    { state }
  )
}

async function scheduleScanOverdueOwnerTasks(
  ctx: MutationCtx,
  state: OverdueScanState
) {
  await ctx.scheduler.runAfter(
    0,
    internal.notifications.due._scanOverdueOwnerTasks,
    { state }
  )
}

function ownerScanState(
  nowMs: number,
  ownerTable: OverdueScanState["ownerTable"],
  ownerCursor: string | null
): OverdueScanState {
  return {
    nowMs,
    ownerTable,
    ownerCursor,
    owner: null,
    currentPhaseSortKey: null,
    taskCursor: null,
    summaryTaskIds: [],
    overdueCount: 0,
  }
}

async function taskIsOverdue(
  ctx: MutationCtx,
  task: Doc<"tasks">,
  today: string,
  currentPhaseSortKey: string | null,
  phaseSortKeyCache: Map<Id<"phases">, string | null>
) {
  if (task.dueDate !== null) return task.dueDate < today
  if (currentPhaseSortKey === null || task.parent.type !== "phases") {
    return false
  }

  const phaseId = task.parent.id
  let taskPhaseSortKey = phaseSortKeyCache.get(phaseId)
  if (taskPhaseSortKey === undefined) {
    taskPhaseSortKey = (await ctx.db.get("phases", phaseId))?.sortKey ?? null
    phaseSortKeyCache.set(phaseId, taskPhaseSortKey)
  }
  return taskPhaseSortKey !== null && taskPhaseSortKey < currentPhaseSortKey
}

async function scanDueSoonPage(
  ctx: MutationCtx,
  nowMs: number,
  cursor: string | null
) {
  const tomorrow = localDateOffset(localToday(nowMs), 1)
  markPaginate(ctx, "dueSoon tasks")
  const page = await ctx.db
    .query("tasks")
    .withIndex("by_dueDate", (q) => q.eq("dueDate", tomorrow))
    .paginate({ numItems: DUE_SOON_PAGE_SIZE, cursor })

  for (const task of page.page) {
    if (isTerminalComplete(task.status) || !Array.isArray(task.assigneeIds)) {
      continue
    }
    await scheduleNotificationEvent(ctx, {
      kind: "taskDueSoon",
      taskId: task._id,
      dueDate: tomorrow,
    })
  }

  if (!page.isDone) {
    await ctx.scheduler.runAfter(
      0,
      internal.notifications.due._continueDueSoonScan,
      {
        nowMs,
        cursor: page.continueCursor,
      }
    )
    return
  }

  // Due-soon messages are held for the catch-up. Overdue ones are left to the
  // first scan after the pause, which reports whatever is still overdue.
  if (await isDiscordPaused(ctx, nowMs)) return

  await scheduleSelectOverdueOwner(
    ctx,
    ownerScanState(nowMs, "competitions", null)
  )
}

async function selectOverdueOwner(ctx: MutationCtx, state: OverdueScanState) {
  let owner: NonNullable<OverdueScanState["owner"]>
  let phaseId: Id<"phases"> | null
  let ownerCursor: string

  if (state.ownerTable === "competitions") {
    markPaginate(ctx, "select competitions")
    const page = await ctx.db.query("competitions").paginate({
      numItems: 1,
      cursor: state.ownerCursor,
    })
    if (page.page.length === 0) {
      await scheduleSelectOverdueOwner(
        ctx,
        ownerScanState(state.nowMs, "projects", null)
      )
      return
    }
    const competition = page.page[0]
    if (isCompetitionCancelled(competition)) {
      await scheduleSelectOverdueOwner(ctx, {
        ...state,
        ownerCursor: page.continueCursor,
      })
      return
    }
    owner = { type: "competitions", id: competition._id }
    phaseId = competition.phaseId
    ownerCursor = page.continueCursor
  } else {
    markPaginate(ctx, "select projects")
    const page = await ctx.db.query("projects").paginate({
      numItems: 1,
      cursor: state.ownerCursor,
    })
    if (page.page.length === 0) {
      return
    }
    const project = page.page[0]
    owner = { type: "projects", id: project._id }
    phaseId = project.phaseId
    ownerCursor = page.continueCursor
  }

  await scheduleScanOverdueOwnerTasks(ctx, {
    ...state,
    ownerCursor,
    owner,
    currentPhaseSortKey:
      phaseId === null
        ? null
        : ((await ctx.db.get("phases", phaseId))?.sortKey ?? null),
    taskCursor: null,
    summaryTaskIds: [],
    overdueCount: 0,
  })
}

async function scanOverdueOwnerTasks(
  ctx: MutationCtx,
  state: OverdueScanState
) {
  const owner = state.owner
  if (owner === null) {
    return
  }

  const today = localToday(state.nowMs)
  markPaginate(ctx, "scan owner tasks")
  const page = await tasksByRoot(ctx, owner).paginate({
    numItems: OVERDUE_TASK_PAGE_SIZE,
    cursor: state.taskCursor,
  })
  const phaseSortKeyCache = new Map<Id<"phases">, string | null>()
  const summaryTaskIds = [...state.summaryTaskIds]
  let overdueCount = state.overdueCount

  for (const task of page.page) {
    if (
      isTerminalComplete(task.status) ||
      !(await taskIsOverdue(
        ctx,
        task,
        today,
        state.currentPhaseSortKey,
        phaseSortKeyCache
      ))
    ) {
      continue
    }
    await scheduleNotificationEvent(ctx, {
      kind: "taskOverdue",
      taskId: task._id,
      today,
    })
    overdueCount += 1
    if (summaryTaskIds.length < SUMMARY_TASK_PREVIEW_LIMIT) {
      summaryTaskIds.push(task._id)
    }
  }

  if (!page.isDone) {
    await scheduleScanOverdueOwnerTasks(ctx, {
      ...state,
      taskCursor: page.continueCursor,
      summaryTaskIds,
      overdueCount,
    })
    return
  }

  if (overdueCount > 0) {
    await scheduleNotificationEvent(ctx, {
      kind: "ownerOverdueSummary",
      owner,
      today,
      taskIds: summaryTaskIds,
      totalCount: overdueCount,
    })
  }

  await scheduleSelectOverdueOwner(
    ctx,
    ownerScanState(state.nowMs, state.ownerTable, state.ownerCursor)
  )
}

async function claimDailyScan(ctx: MutationCtx, today: string) {
  const existing = await ctx.db
    .query("notificationDueScanStates")
    .withIndex("by_key", (q) => q.eq("key", DAILY_SCAN_STATE_KEY))
    .unique()
  if (existing?.lastRunDate === today) {
    return false
  }
  if (existing === null) {
    await ctx.db.insert("notificationDueScanStates", {
      key: DAILY_SCAN_STATE_KEY,
      lastRunDate: today,
    })
  } else {
    await ctx.db.patch("notificationDueScanStates", existing._id, {
      lastRunDate: today,
    })
  }
  return true
}

export const runDueScan = internalMutation({
  args: { nowMs: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const nowMs = args.nowMs ?? Date.now()
    if (
      !isConfiguredLocalTimeInWindow(
        SCAN_WINDOW_START_HOUR,
        SCAN_WINDOW_END_HOUR,
        nowMs
      ) ||
      !(await claimDailyScan(ctx, localToday(nowMs)))
    ) {
      return
    }
    await scanDueSoonPage(ctx, nowMs, null)
  },
})

export const _continueDueSoonScan = internalMutation({
  args: {
    nowMs: v.number(),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    await scanDueSoonPage(ctx, args.nowMs, args.cursor)
  },
})

export const _selectOverdueOwner = internalMutation({
  args: { state: overdueScanStateValidator },
  handler: async (ctx, args) => {
    await selectOverdueOwner(ctx, args.state)
  },
})

export const _scanOverdueOwnerTasks = internalMutation({
  args: { state: overdueScanStateValidator },
  handler: async (ctx, args) => {
    await scanOverdueOwnerTasks(ctx, args.state)
  },
})

export const recordOverdueSummaryMessage = internalMutation({
  args: discordOverdueSummaryMessageFields,
  handler: async (ctx, args) => {
    await ctx.db.insert("discordOverdueSummaryMessages", args)
    const messages = await ctx.db
      .query("discordOverdueSummaryMessages")
      .withIndex("by_ownerId_and_channelId_and_today", (q) =>
        q.eq("ownerId", args.ownerId).eq("channelId", args.channelId)
      )
      .order("desc")
      .take(SUMMARY_MESSAGE_CLEANUP_LIMIT + 1)

    // Keep the newest summary date even if an older dispatch finishes later.
    if (messages.length > 1) {
      await ctx.scheduler.runAfter(
        0,
        internal.notifications.dispatch.deleteOverdueSummaryMessages,
        {
          channelId: args.channelId,
          messages: messages
            .slice(1)
            .map(({ _id, messageId }) => ({ _id, messageId })),
          attempt: 0,
        }
      )
    }
  },
})

export const forgetDeletedOverdueSummaryMessages = internalMutation({
  args: { ids: v.array(v.id("discordOverdueSummaryMessages")) },
  handler: async (ctx, { ids }) => {
    for (const id of ids) {
      if (await ctx.db.get("discordOverdueSummaryMessages", id)) {
        await ctx.db.delete("discordOverdueSummaryMessages", id)
      }
    }
  },
})
