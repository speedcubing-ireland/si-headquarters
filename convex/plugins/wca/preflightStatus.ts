import { v } from "convex/values"
import { preflightConfig } from "@/config/lib/organisation"
import { env, query } from "@/convex/_generated/server"
import { requireTaskIntegrationAccess } from "@/convex/access/authorize"
import { getCompetitionForTask } from "@/convex/tasks/hierarchy"

export const forTask = query({
  args: { taskId: v.id("tasks") },
  returns: v.object({
    competitionId: v.union(v.string(), v.null()),
    configured: v.boolean(),
  }),
  handler: async (ctx, { taskId }) => {
    const { task } = await requireTaskIntegrationAccess(ctx, taskId)
    const competition = await getCompetitionForTask(ctx, task)
    return {
      competitionId: competition?.wcaCompetitionId ?? null,
      configured:
        preflightConfig !== undefined &&
        Boolean(env.OPENROUTER_API_KEY?.trim()),
    }
  },
})
