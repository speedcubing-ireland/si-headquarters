import { paginationOptsValidator } from "convex/server"
import { v } from "convex/values"
import { internalQuery, query } from "@/convex/_generated/server"
import { requirePrincipal } from "@/convex/permissions/principal"
import {
  canReadProject,
  requireProjectForRead,
  requireProjectForUpdate,
} from "@/convex/projects/access"
import { CERTIFICATE_TASK_KEYS } from "@/convex/templates/registry"
import { readCertificate, readPrintBatch } from "./model"

export const loadCertificatePdfPage = internalQuery({
  args: {
    projectId: v.id("projects"),
    flowId: v.id("tasks"),
  },
  returns: v.union(
    v.object({
      designId: v.string(),
      pageNumber: v.number(),
      pageId: v.nullable(v.string()),
    }),
    v.null()
  ),
  handler: async (ctx, { projectId, flowId }) => {
    const { principal, project } = await requireProjectForUpdate(ctx, projectId)
    if (project.workbenches?.includes("certificates") !== true) return null
    const flow = await ctx.db.get("tasks", flowId)
    if (flow === null) return null
    const certificate = await readCertificate(ctx, principal, project, flow)
    const details = certificate?.row.details
    const designId = details?.canva?.designId
    if (details?.canEdit !== true || designId == null) return null
    return { designId, pageNumber: details.pdfPage, pageId: details.pdfPageId }
  },
})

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

export const getBatch = query({
  args: { projectId: v.id("projects"), batchTaskId: v.id("tasks") },
  handler: async (ctx, { projectId, batchTaskId }) => {
    const [principal, project, task] = await Promise.all([
      requirePrincipal(ctx),
      ctx.db.get("projects", projectId),
      ctx.db.get("tasks", batchTaskId),
    ])
    if (
      !project ||
      task?.root.type !== "projects" ||
      task.root.id !== projectId ||
      project.workbenches?.includes("certificates") !== true ||
      !(await canReadProject(ctx, principal, project))
    ) {
      return null
    }
    return readPrintBatch(ctx, principal, project, task)
  },
})
