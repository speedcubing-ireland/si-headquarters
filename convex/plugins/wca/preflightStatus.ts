import { v } from "convex/values"
import { preflightConfig } from "@/config/lib/organisation"
import { env, query } from "@/convex/_generated/server"
import { requireTaskIntegrationAccess } from "@/convex/access/authorize"
import { getLinkedWcaCompetitionId } from "@/convex/integrations/objectResourcesModel"

export const forTask = query({
  args: { taskId: v.id("tasks") },
  returns: v.object({
    competitionId: v.union(v.string(), v.null()),
    configured: v.boolean(),
  }),
  handler: async (ctx, { taskId }) => {
    const { competitionId } = await requireTaskIntegrationAccess(ctx, taskId)
    return {
      competitionId: await getLinkedWcaCompetitionId(ctx, competitionId),
      configured:
        preflightConfig !== undefined &&
        Boolean(env.OPENROUTER_API_KEY?.trim()),
    }
  },
})
