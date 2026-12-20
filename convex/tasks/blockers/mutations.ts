import { mutation } from "@/convex/_generated/server"
import { insertBlocker } from "@/convex/tasks/blockers/loader"
import { scheduleTaskUnblockedIfReady } from "@/convex/notifications/events"
import { requireTaskManageAccess } from "@/convex/tasks/access"
import { taskRootsMatch } from "@/convex/tasks/hierarchy"
import { v } from "convex/values"

export const addBlocker = mutation({
  args: {
    blockedTaskId: v.id("tasks"),
    blockingTaskId: v.id("tasks"),
  },
  handler: async (ctx, args) => {
    const [blockedAccess, blockingAccess] = await Promise.all([
      requireTaskManageAccess(ctx, args.blockedTaskId),
      requireTaskManageAccess(ctx, args.blockingTaskId),
    ])
    const blockedTask = blockedAccess.task
    const blockingTask = blockingAccess.task

    if (!taskRootsMatch(blockedTask, blockingTask)) {
      throw new Error("Blockers must belong to the same competition or project")
    }

    return await insertBlocker(
      ctx,
      { taskId: blockedTask._id, phaseId: blockedTask.rootPhase.id },
      { taskId: blockingTask._id, phaseId: blockingTask.rootPhase.id }
    )
  },
})

export const removeBlocker = mutation({
  args: {
    id: v.id("taskBlockers"),
  },
  handler: async (ctx, args) => {
    const edge = await ctx.db.get("taskBlockers", args.id)
    if (!edge) return
    const { principal } = await requireTaskManageAccess(ctx, edge.blockedTaskId)

    await ctx.db.delete("taskBlockers", args.id)
    await scheduleTaskUnblockedIfReady(
      ctx,
      edge.blockedTaskId,
      principal.userId
    )
  },
})
