import { v } from "convex/values"
import { query } from "@/convex/_generated/server"
import { requireTaskIntegrationAccess } from "@/convex/access/authorize"
import {
  findIntegrationDefinition,
  listIntegrationDefinitions,
  toIntegrationDefinitionMeta,
} from "@/convex/integrations/taskIntegrations/registry"
import {
  taskIntegrationDefinitionMeta,
  taskIntegrationListRow,
} from "@/convex/integrations/taskIntegrations/validators"
import { getLinkedWcaCompetitionId } from "@/convex/integrations/objectResourcesModel"
import { TASK_INTEGRATION_IDS } from "@/convex/integrations/taskIntegrations/constants"

export const listAvailableForTask = query({
  args: { taskId: v.id("tasks") },
  returns: v.array(taskIntegrationDefinitionMeta),
  handler: async (ctx, args) => {
    const { competitionId } = await requireTaskIntegrationAccess(
      ctx,
      args.taskId
    )
    if (competitionId === null) {
      return []
    }
    const rows = await ctx.db
      .query("taskIntegrations")
      .withIndex("by_taskId", (q) => q.eq("taskId", args.taskId))
      .take(TASK_INTEGRATION_IDS.length)
    const attached = new Set(rows.map((row) => row.integrationId))
    return listIntegrationDefinitions()
      .filter((definition) => !attached.has(definition.id))
      .map(toIntegrationDefinitionMeta)
  },
})

export const listForTask = query({
  args: { taskId: v.id("tasks") },
  returns: v.array(taskIntegrationListRow),
  handler: async (ctx, args) => {
    const { competitionId } = await requireTaskIntegrationAccess(
      ctx,
      args.taskId
    )
    const rows = await ctx.db
      .query("taskIntegrations")
      .withIndex("by_taskId", (q) => q.eq("taskId", args.taskId))
      .take(TASK_INTEGRATION_IDS.length)
    // A task can move between competitions. Keep the old draft out of the
    // response even if the caller never renders the preflight card.
    const currentWcaId = rows.some(
      (row) => row.output?.kind === "wca_preflight"
    )
      ? await getLinkedWcaCompetitionId(ctx, competitionId)
      : null
    // Already attached integrations may have been disabled in organisation config.
    return rows.flatMap((row) => {
      const integration = findIntegrationDefinition(row.integrationId)
      if (integration === undefined) return []
      const definition = toIntegrationDefinitionMeta(integration)
      if (
        row.output?.kind === "wca_preflight" &&
        row.output.competitionId !== currentWcaId
      ) {
        const completed = row.status === "completed"
        return [
          {
            ...row,
            definition,
            output: null,
            status: completed ? ("idle" as const) : row.status,
            lastMessage: completed
              ? "The WCA link changed. Run checks again for the current competition."
              : row.lastMessage,
          },
        ]
      }
      return [{ ...row, definition }]
    })
  },
})
