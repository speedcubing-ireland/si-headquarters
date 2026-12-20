import { query } from "@/convex/_generated/server"
import { requirePrincipal } from "@/convex/permissions/principal"
import { loadTaskBoardData } from "@/convex/tasks/boardData"
import { createTaskBoardReader, taskBoardRow } from "@/convex/tasks/boardReader"
import { taskStatusType } from "@/convex/tasks/status/validators"
import { v } from "convex/values"

export const listForBoard = query({
  args: {
    teamId: v.optional(v.id("teams")),
    assignedToMe: v.optional(v.boolean()),
    competitionId: v.optional(v.string()),
    phaseId: v.optional(v.string()),
    effectiveStatuses: v.optional(v.array(taskStatusType)),
  },
  returns: v.array(taskBoardRow),
  handler: async (ctx, args) => {
    const principal = await requirePrincipal(ctx)
    if (args.effectiveStatuses?.length === 0) return []
    const competitionId =
      args.competitionId === undefined
        ? undefined
        : ctx.db.normalizeId("competitions", args.competitionId)
    const phaseId =
      args.phaseId === undefined
        ? undefined
        : ctx.db.normalizeId("phases", args.phaseId)
    if (competitionId === null || phaseId === null) return []
    const data = await loadTaskBoardData(ctx, principal, {
      teamId: args.teamId,
      assignedToMe: args.assignedToMe ?? false,
      competitionId,
      phaseId,
    })
    if (!data.selectedTaskIds.size) return []
    const reader = createTaskBoardReader(ctx, data)
    const summaries = await reader.getSummaries({
      effectiveStatuses: args.effectiveStatuses,
    })
    return await reader.hydrateRows(summaries)
  },
})
