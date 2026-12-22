import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { QueryCtx } from "@/convex/_generated/server"
import { competitionPrimaryStart } from "@/convex/competitions/dates"
import {
  isCompetitionCancelled,
  isCompetitionComplete,
} from "@/convex/competitions/lifecycle"
import { findIntegrationDefinition } from "@/convex/integrations/taskIntegrations/registry"
import { canPerform, type Principal } from "@/convex/permissions/principal"
import { createTaskReader } from "@/convex/tasks/view"
import { canManageTaskWithRoots } from "@/convex/tasks/access"
import {
  TaskStatusLoader,
  buildSubtasksWithStatusViews,
  buildTaskStatusViewWithFlowPosition,
} from "@/convex/tasks/status/resolver"
import { isTerminalComplete } from "@/convex/tasks/status/rules"
import { CERTIFICATE_TASK_KEYS as keys } from "@/convex/templates/registry"
import { MAX_BATCH_SIZE } from "./constants"

async function activePlan(
  ctx: QueryCtx,
  record: Doc<"taskWorkbenchData"> | null,
  project: Doc<"projects">
) {
  if (record?.batchTaskId == null || record.batchProjectId === null) return null
  const [task, owner] = await Promise.all([
    ctx.db.get("tasks", record.batchTaskId),
    record.batchProjectId === project._id
      ? project
      : ctx.db.get("projects", record.batchProjectId),
  ])
  if (
    !task ||
    task.root.id !== owner?._id ||
    isTerminalComplete(task.status) ||
    owner.workbenches?.includes("certificates") !== true ||
    owner.workbenchAttachmentIds?.certificates !== record.batchAttachmentId
  )
    return null
  return task
}

export function loadBatchMembership(ctx: QueryCtx, batchTaskId: Id<"tasks">) {
  return ctx.db
    .query("taskWorkbenchData")
    .withIndex("by_batchTaskId", (q) => q.eq("batchTaskId", batchTaskId))
    .take(MAX_BATCH_SIZE + 1)
}

async function competitionInactiveReason(
  ctx: QueryCtx,
  competition: Doc<"competitions">
): Promise<string | null> {
  if (isCompetitionCancelled(competition)) return "Competition cancelled"
  const phase =
    competition.phaseId === null
      ? null
      : await ctx.db.get("phases", competition.phaseId)
  if (
    phase &&
    isCompetitionComplete(competition, new Map([[phase._id, phase]]))
  ) {
    return "Competition completed"
  }
  return null
}

export async function liveCompetition(ctx: QueryCtx, id: Id<"competitions">) {
  const competition = await ctx.db.get("competitions", id)
  return competition &&
    (await competitionInactiveReason(ctx, competition)) === null
    ? competition
    : null
}

export async function readCertificate(
  ctx: QueryCtx,
  principal: Principal,
  project: Doc<"projects">,
  flow: Doc<"tasks">,
  includeInactive = false
) {
  if (flow.root.type !== "competitions" || flow.templateKey !== keys.flow)
    return null
  const competition = await ctx.db.get("competitions", flow.root.id)
  if (
    !competition ||
    !canPerform(principal, "read", "Competition", competition)
  )
    return null
  const inactiveReason =
    (await competitionInactiveReason(ctx, competition)) ??
    (flow.status === "cancelled" ? "Certificate flow cancelled" : null)
  if (inactiveReason !== null && !includeInactive) return null
  const base = {
    flowId: flow._id,
    name: competition.name,
    competitionId: competition._id,
    start: competitionPrimaryStart(competition.compDates),
    inactiveReason,
  }
  const reader = createTaskReader(ctx)
  const steps = await buildSubtasksWithStatusViews(reader.loader, flow)
  const step = (key: string) => {
    const matches = steps.filter(
      ({ task }) =>
        task.templateKey === key &&
        task.root.id === competition._id &&
        task.kind === "standard"
    )
    return matches.length === 1 ? matches[0] : null
  }
  const design = step(keys.design)
  const order = step(keys.order)
  if (!design || !order || flow.kind !== "flow")
    return {
      row: { ...base, details: null },
      integration: null,
      recordId: null,
      stored: null,
    }
  const canEdit = canPerform(principal, "update", "Competition", competition)
  const [integration, stored, reviewDetails] = await Promise.all([
    canEdit && findIntegrationDefinition("canva.certificates")
      ? ctx.db
          .query("taskIntegrations")
          .withIndex("by_taskId_and_integrationId", (q) =>
            q
              .eq("taskId", design.task._id)
              .eq("integrationId", "canva.certificates")
          )
          .unique()
      : null,
    ctx.db
      .query("taskWorkbenchData")
      .withIndex("by_taskId", (q) => q.eq("taskId", order.task._id))
      .unique(),
    reader.getReviewDetails(design.task._id),
  ])
  const record = stored?.competitionId === competition._id ? stored : null
  const activeBatch = await activePlan(ctx, record, project)
  const otherProject =
    activeBatch !== null && activeBatch.root.id !== project._id
  const designStatus = design.statusView.effectiveStatus
  const orderStatus = order.statusView.effectiveStatus
  const orderRecorded = orderStatus === "done" && record?.data.purchase != null
  const canGenerate =
    inactiveReason === null &&
    !!integration &&
    (integration.status === "idle" || integration.status === "error") &&
    !integration.output &&
    !isTerminalComplete(designStatus) &&
    designStatus !== "awaiting-review"
  const canLinkExisting =
    inactiveReason === null &&
    !!integration &&
    integration.status !== "running" &&
    !integration.output &&
    !isTerminalComplete(designStatus) &&
    designStatus !== "awaiting-review"
  const canPlan =
    inactiveReason === null &&
    !activeBatch &&
    !isTerminalComplete(orderStatus) &&
    designStatus !== "cancelled"
  const canOrder =
    inactiveReason === null &&
    !otherProject &&
    designStatus === "done" &&
    order.statusView.statusOptions.includes("done")
  const row = {
    ...base,
    details: {
      canEdit,
      canGenerate,
      canLinkExisting,
      canPlan,
      canOrder,
      designId: design.task._id,
      designStatus,
      review: design.statusView.review,
      reviewers: reviewDetails.reviewers,
      paused:
        flow.statusIntent.type === "manual" &&
        flow.statusIntent.status === "backlog",
      submitStatus:
        design.statusView.statusOptions.find(
          (status) => status === "awaiting-review" || status === "done"
        ) ?? null,
      canva: integration && {
        id: integration._id,
        status: integration.status,
        message: integration.lastMessage,
        designId:
          integration.output?.kind === "canva_design"
            ? integration.output.designId
            : null,
        url:
          integration.output?.kind === "canva_design"
            ? integration.output.designUrl
            : null,
      },
      orderId: order.task._id,
      orderStatus,
      dueDate: order.task.dueDate,
      pdfPage: record?.data.pdfPage ?? 1,
      pdfPageId: record?.data.pdfPageId ?? null,
      batch:
        activeBatch && !otherProject
          ? {
              id: activeBatch._id,
              name: activeBatch.name,
              dueDate: activeBatch.dueDate,
            }
          : null,
      otherProject,
      orderRecorded,
      purchase: canEdit && orderRecorded ? record.data.purchase : null,
      previousPurchase: canEdit
        ? (record?.data.previousPurchase ?? null)
        : null,
    },
  }
  return { row, integration, recordId: stored?._id ?? null, stored }
}

function memberCompletionBlocker(
  row: NonNullable<Awaited<ReturnType<typeof readCertificate>>>["row"]
) {
  const { details, inactiveReason } = row
  if (!details) return "Certificate setup changed"
  if (inactiveReason !== null || details.orderStatus === "cancelled")
    return null
  if (details.designStatus === "awaiting-review")
    return "Awaiting design approval"
  if (details.designStatus !== "done") return "Design incomplete"
  if (details.orderStatus === "done") return null
  if (!details.canEdit)
    return "You don’t have permission to complete this order task"
  return details.canOrder ? null : "Order task is blocked"
}

export async function readPrintBatch(
  ctx: QueryCtx,
  principal: Principal,
  project: Doc<"projects">,
  task: Doc<"tasks">
) {
  const records = await loadBatchMembership(ctx, task._id)
  if (!records.length || records.length > MAX_BATCH_SIZE) return null
  const entries = await Promise.all(
    records.map(async (record) => {
      if (record.batchProjectId !== project._id) return null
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
        inactiveReason: entry.row.inactiveReason ?? "Certificate setup changed",
      }
    })
  )
  const members = entries.filter((row) => row !== null)
  if (!members.length) return null
  const attachmentId = project.workbenchAttachmentIds?.certificates
  const currentRecords = records.filter(
    (record) =>
      record.batchProjectId === project._id &&
      record.batchAttachmentId === attachmentId
  )
  const active = !isTerminalComplete(task.status) && currentRecords.length > 0
  const canManage =
    active &&
    (await canManageTaskWithRoots(ctx, principal, {
      rootCompetition: null,
      rootProject: project,
    }))
  const statusOptions = canManage
    ? (
        await buildTaskStatusViewWithFlowPosition(
          new TaskStatusLoader(ctx),
          task
        )
      ).statusOptions
    : []
  const completeMembership = members.length === records.length
  const blockers: {
    flowId: Id<"tasks"> | null
    name: string
    reason: string
  }[] = members.flatMap((row) => {
    const reason = memberCompletionBlocker(row)
    return reason ? [{ flowId: row.flowId, name: row.name, reason }] : []
  })
  let batchBlocker: string | null = null
  if (!active || currentRecords.length !== records.length)
    batchBlocker = "This print batch has changed or is no longer active."
  else if (!completeMembership)
    batchBlocker =
      "Some batch competitions are unavailable or you don’t have access to them."
  else if (!canManage)
    batchBlocker = "You don’t have permission to complete the batch task."
  else if (!statusOptions.includes("done"))
    batchBlocker =
      "The batch task is blocked. Open it to check its status and approvals."
  if (batchBlocker !== null)
    blockers.unshift({ flowId: null, name: task.name, reason: batchBlocker })
  return {
    id: task._id,
    name: task.name,
    status: task.status,
    dueDate: task.dueDate,
    phaseId: task.rootPhase.id,
    assigneeIds: task.assigneeIds,
    members,
    completeMembership,
    active,
    canCancel: statusOptions.includes("cancelled"),
    completion:
      blockers.length > 0
        ? { ready: false as const, blockers }
        : {
            ready: true as const,
            orderIds: records.map((record) => record.taskId),
          },
  }
}
