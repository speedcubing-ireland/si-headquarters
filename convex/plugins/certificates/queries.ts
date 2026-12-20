import { paginationOptsValidator } from "convex/server"
import { v } from "convex/values"
import { internalQuery, query } from "@/convex/_generated/server"
import { requirePrincipal } from "@/convex/permissions/principal"
import {
  canReadProject,
  requireProjectForRead,
  requireProjectForUpdate,
} from "@/convex/projects/access"
import { canManageTaskWithRoots } from "@/convex/tasks/access"
import {
  TaskStatusLoader,
  buildTaskStatusViewWithFlowPosition,
} from "@/convex/tasks/status/resolver"
import { isTerminalComplete } from "@/convex/tasks/status/rules"
import { CERTIFICATE_TASK_KEYS } from "@/convex/templates/registry"
import { loadBatchMembership, readCertificate } from "./model"
import { MAX_BATCH_SIZE } from "./constants"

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
    const records = await loadBatchMembership(ctx, batchTaskId)
    if (!records.length || records.length > MAX_BATCH_SIZE) return null
    const entries = await Promise.all(
      records.map(async (record) => {
        if (record.batchProjectId !== projectId) return null
        const order = await ctx.db.get("tasks", record.taskId)
        if (
          order?.root.type !== "competitions" ||
          order.root.id !== record.competitionId ||
          order.parent.type !== "tasks"
        ) {
          return null
        }
        const flow = await ctx.db.get("tasks", order.parent.id)
        const entry = flow
          ? await readCertificate(ctx, principal, project, flow, true)
          : null
        if (!entry || entry.row.competitionId !== record.competitionId)
          return null
        if (entry.row.details?.orderId === order._id) return entry.row
        return {
          ...entry.row,
          details: null,
          inactiveReason:
            entry.row.inactiveReason ?? "Certificate setup changed",
        }
      })
    )
    const members = entries.filter((row) => row !== null)
    if (!members.length) return null
    const active =
      !isTerminalComplete(task.status) &&
      records.some(
        (record) =>
          record.batchProjectId === projectId &&
          record.batchReleased !== true &&
          record.batchAttachmentId ===
            project.workbenchAttachmentIds?.certificates
      )
    const canManage =
      active &&
      (await canManageTaskWithRoots(ctx, principal, {
        rootCompetition: null,
        rootProject: project,
      }))
    const canCancel =
      canManage &&
      (
        await buildTaskStatusViewWithFlowPosition(
          new TaskStatusLoader(ctx),
          task
        )
      ).statusOptions.includes("cancelled")
    return {
      id: task._id,
      name: task.name,
      status: task.status,
      dueDate: task.dueDate,
      phaseId: task.rootPhase.id,
      assigneeIds: task.assigneeIds,
      members,
      completeMembership: members.length === records.length,
      active,
      canCancel,
    }
  },
})
