import { v } from "convex/values"
import { preflightConfig } from "@/config/lib/organisation"
import { env, query } from "@/convex/_generated/server"
import { requireTaskIntegrationAccess } from "@/convex/access/authorize"
import { getLinkedWcaCompetition } from "@/convex/integrations/objectResourcesModel"

export const forTask = query({
  args: { taskId: v.id("tasks") },
  returns: v.object({
    competitionId: v.union(v.string(), v.null()),
    competitionName: v.union(v.string(), v.null()),
    competitionUrl: v.union(v.string(), v.null()),
    configured: v.boolean(),
  }),
  handler: async (ctx, { taskId }) => {
    const { competitionId } = await requireTaskIntegrationAccess(ctx, taskId)
    const competition = await getLinkedWcaCompetition(ctx, competitionId)
    return {
      competitionId: competition?.id ?? null,
      competitionName: competition?.name ?? null,
      competitionUrl: competition?.url ?? null,
      configured:
        preflightConfig !== undefined && Boolean(env.GEMINI_API_KEY?.trim()),
    }
  },
})
