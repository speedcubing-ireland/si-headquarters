import { v } from "convex/values"
import { mutation } from "@/convex/_generated/server"
import { requireProjectForUpdate } from "@/convex/projects/access"
import { workbenchId } from "./validators"

export const setAttached = mutation({
  args: { projectId: v.id("projects"), id: workbenchId, attached: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { projectId, id, attached }) => {
    const { project } = await requireProjectForUpdate(ctx, projectId)
    const ids = new Set(project.workbenches)
    // An attachment has its own identity so reattaching cannot revive old plans.
    if (ids.has(id) === attached) return null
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
