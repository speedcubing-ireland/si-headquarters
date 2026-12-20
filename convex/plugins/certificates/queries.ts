import { paginationOptsValidator } from "convex/server"
import { v } from "convex/values"
import { query } from "@/convex/_generated/server"
import { requireProjectForRead } from "@/convex/projects/access"
import { CERTIFICATE_TASK_KEYS } from "@/convex/templates/registry"
import { readCertificate } from "./model"

export const list = query({
  args: {
    projectId: v.id("projects"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { projectId, paginationOpts }) => {
    const { principal, project } = await requireProjectForRead(ctx, projectId)
    if (project.workbenches?.includes("certificates") !== true)
      return { page: [], isDone: true, continueCursor: "" }
    const result = await ctx.db
      .query("tasks")
      .withIndex("by_templateKey_and_root_type", (q) =>
        q
          .eq("templateKey", CERTIFICATE_TASK_KEYS.flow)
          .eq("root.type", "competitions")
      )
      .order("desc")
      .paginate(paginationOpts)
    const rows = await Promise.all(
      result.page.map((flow) => readCertificate(ctx, principal, project, flow))
    )
    return {
      ...result,
      page: rows.flatMap((entry) => (entry ? [entry.row] : [])),
    }
  },
})
