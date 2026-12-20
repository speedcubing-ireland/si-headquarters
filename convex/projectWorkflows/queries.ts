import { v } from "convex/values"
import { query } from "@/convex/_generated/server"
import { requirePrincipal } from "@/convex/permissions/principal"
import { requireProjectForRead } from "@/convex/projects/access"
import {
  getProjectWorkflowDefinition,
  listProjectWorkflowDefinitions,
  toProjectWorkflowDefinitionMeta,
} from "@/convex/projectWorkflows/registry"
import {
  projectWorkflowDefinitionMeta,
  projectWorkflowRow,
  projectWorkflowRunFields,
} from "@/convex/projectWorkflows/validators"

export const listDefinitions = query({
  args: {},
  returns: v.array(projectWorkflowDefinitionMeta),
  handler: async (ctx) => {
    await requirePrincipal(ctx)
    return listProjectWorkflowDefinitions().map(toProjectWorkflowDefinitionMeta)
  },
})

export const listForProject = query({
  args: { projectId: v.id("projects") },
  returns: v.array(
    v.object({
      ...projectWorkflowRow.fields,
      latestRun: v.nullable(
        v.object({
          status: projectWorkflowRunFields.status,
          summary: projectWorkflowRunFields.summary,
          error: projectWorkflowRunFields.error,
        })
      ),
    })
  ),
  handler: async (ctx, args) => {
    await requireProjectForRead(ctx, args.projectId)
    const rows = await ctx.db
      .query("projectWorkflows")
      .withIndex("by_projectId", (q) => q.eq("projectId", args.projectId))
      .collect()
    return await Promise.all(
      rows.map(async (row) => {
        const latest = await ctx.db
          .query("workflowRuns")
          .withIndex("by_projectWorkflowId_and_queuedAt", (q) =>
            q.eq("projectWorkflowId", row._id)
          )
          .order("desc")
          .first()
        return {
          ...row,
          definition: toProjectWorkflowDefinitionMeta(
            getProjectWorkflowDefinition(row.workflowId)
          ),
          latestRun: latest && {
            status: latest.status,
            summary: latest.summary,
            error: latest.error,
          },
        }
      })
    )
  },
})
