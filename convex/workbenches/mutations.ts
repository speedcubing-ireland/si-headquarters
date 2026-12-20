import { v } from "convex/values"
import { internalMutation, mutation } from "@/convex/_generated/server"
import { requireProjectForUpdate } from "@/convex/projects/access"
import { workbenchId } from "./validators"

export const setAttached = mutation({
  args: { projectId: v.id("projects"), id: workbenchId, attached: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { projectId, id, attached }) => {
    const { project } = await requireProjectForUpdate(ctx, projectId)
    const ids = new Set(project.workbenches)
    // An attachment has its own identity so reattaching cannot revive old plans.
    if (ids.has(id) === attached) {
      // Preserve an explicit detach for the import.
      if (!attached && project.workbenches === undefined)
        await ctx.db.patch("projects", projectId, { workbenches: [] })
      return null
    }
    if (attached) ids.add(id)
    else ids.delete(id)
    await ctx.db.patch("projects", projectId, {
      workbenches: [...ids],
      ...(attached
        ? {
            workbenchAttachmentIds: {
              ...project.workbenchAttachmentIds,
              [id]: crypto.randomUUID(),
            },
          }
        : {}),
    })
    return null
  },
})

// One-off import from the pre-upgrade export. An explicit removal writes [].
export const importCertificateProjects = internalMutation({
  args: { projectIds: v.array(v.id("projects")), dryRun: v.boolean() },
  returns: v.number(),
  handler: async (ctx, { projectIds, dryRun }) => {
    if (projectIds.length > 100)
      throw new Error("Import up to 100 projects at a time.")
    let count = 0
    for (const id of new Set(projectIds)) {
      const project = await ctx.db.get("projects", id)
      if (!project || project.workbenches !== undefined) continue
      count++
      if (!dryRun)
        await ctx.db.patch("projects", id, { workbenches: ["certificates"] })
    }
    return count
  },
})
