import { ConvexError, v, type Infer } from "convex/values"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import {
  internalMutation,
  mutation,
  type MutationCtx,
} from "@/convex/_generated/server"
import { parseLocalDate } from "@/convex/competitions/dates"
import { throwForbidden } from "@/convex/errors"
import { queueTaskIntegration } from "@/convex/integrations/taskIntegrations/mutations"
import { scheduleTaskStatusNotifications } from "@/convex/notifications/events"
import { buildPrincipalForUserId } from "@/convex/permissions/principal"
import {
  canReadProject,
  requireProjectForUpdate,
} from "@/convex/projects/access"
import { getNextTaskOrder } from "@/convex/tasks/hierarchy"
import { insertTask } from "@/convex/tasks/model"
import { requestTaskStatusChange } from "@/convex/tasks/status/recompute"
import { normalizeNullableText } from "@/convex/utils"
import { CERTIFICATE_TASK_KEYS } from "@/convex/templates/registry"
import { MAX_BATCH_SIZE } from "./constants"
import { isTerminalComplete } from "@/convex/tasks/status/rules"
import {
  TaskStatusLoader,
  buildTaskStatusViewWithFlowPosition,
} from "@/convex/tasks/status/resolver"
import { liveCompetition, loadBatchMembership, readCertificate } from "./model"

const target = v.object({
  flowId: v.id("tasks"),
  designId: v.id("tasks"),
  orderId: v.id("tasks"),
  competitionId: v.id("competitions"),
})
const selection = { projectId: v.id("projects"), items: v.array(target) }

function conflict(message: string): never {
  throw new ConvexError({ code: "CONFLICT", message })
}

async function loadSelection(
  ctx: MutationCtx,
  projectId: Id<"projects">,
  items: Infer<typeof target>[]
) {
  if (
    !items.length ||
    items.length > MAX_BATCH_SIZE ||
    new Set(items.map((item) => item.competitionId)).size !== items.length
  )
    conflict(
      `Choose between 1 and ${String(MAX_BATCH_SIZE)} different competitions.`
    )
  const { principal, project } = await requireProjectForUpdate(ctx, projectId)
  if (project.workbenches?.includes("certificates") !== true)
    conflict("This workbench was removed.")
  const rows = await Promise.all(
    items.map(async (item) => {
      const flow = await ctx.db.get("tasks", item.flowId)
      const entry =
        flow && (await readCertificate(ctx, principal, project, flow))
      if (!entry) conflict("A selected competition is no longer available.")
      const { row } = entry
      if (
        !row.details ||
        row.competitionId !== item.competitionId ||
        row.details.orderId !== item.orderId ||
        row.details.designId !== item.designId
      )
        conflict(
          "The selected certificate tasks have changed. Check your selection."
        )
      if (!row.details.canEdit) throwForbidden()
      return {
        name: row.name,
        competitionId: row.competitionId,
        ...row.details,
        recordId: entry.recordId,
        record:
          entry.stored?.competitionId === row.competitionId
            ? entry.stored
            : null,
        integration: entry.integration,
      }
    })
  )
  return { rows, actor: principal.userId, project }
}

async function saveData(
  ctx: MutationCtx,
  recordId: Id<"taskWorkbenchData"> | null,
  value: Omit<Doc<"taskWorkbenchData">, "_id" | "_creationTime">
) {
  if (recordId) await ctx.db.replace("taskWorkbenchData", recordId, value)
  else await ctx.db.insert("taskWorkbenchData", value)
}

export const generate = mutation({
  args: selection,
  returns: v.null(),
  handler: async (ctx, { projectId, items }) => {
    const { rows } = await loadSelection(ctx, projectId, items)
    await Promise.all(
      rows.map(async (row) => {
        if (!row.canGenerate || !row.integration)
          conflict(`${row.name} is no longer ready for Canva generation.`)
        await queueTaskIntegration(ctx, row.integration)
      })
    )
    return null
  },
})

export const planBatch = mutation({
  args: {
    ...selection,
    phaseId: v.id("phases"),
    name: v.string(),
    assigneeId: v.optional(v.nullable(v.id("users"))),
    dueDate: v.optional(v.nullable(v.string())),
  },
  returns: v.id("tasks"),
  handler: async (
    ctx,
    { projectId, items, phaseId, name, assigneeId, dueDate }
  ) => {
    const { rows, actor, project } = await loadSelection(ctx, projectId, items)
    const phase = await ctx.db.get("phases", phaseId)
    if (phase?.owner.type !== "projects" || phase.owner.id !== projectId)
      conflict("Choose a phase in this project.")
    if (!rows.every((row) => row.canPlan))
      conflict("Some orders are already planned, cancelled or complete.")
    const taskName = name.trim()
    if (!taskName || taskName.length > 150)
      conflict("Enter a batch task name of at most 150 characters.")
    if (dueDate != null && !parseLocalDate(dueDate))
      conflict("Enter a valid due date.")
    if (assigneeId != null) {
      const assignee = await buildPrincipalForUserId(ctx, assigneeId)
      if (!assignee || !(await canReadProject(ctx, assignee, project)))
        conflict("Choose an active assignee who can open this project.")
    }
    const parent = { type: "phases", id: phaseId } as const
    const dates = rows
      .flatMap((row) =>
        row.dueDate !== null && parseLocalDate(row.dueDate) ? [row.dueDate] : []
      )
      .sort()
    const batchTaskId = await insertTask(
      ctx,
      {
        name: taskName,
        description:
          "Use Open print batch to see the linked competitions and record the order after placing it with the supplier.",
        kind: "standard",
        parent,
        root: phase.owner,
        rootPhase: parent,
        order: await getNextTaskOrder(ctx, parent),
        status: "to-do",
        statusIntent: { type: "manual", status: "to-do" },
        owner: { type: "users", id: actor },
        assigneeIds: assigneeId != null ? [assigneeId] : null,
        dueDate: dueDate === undefined ? (dates[0] ?? null) : dueDate,
      },
      actor
    )
    await Promise.all(
      rows.map((row) =>
        saveData(ctx, row.recordId, {
          taskId: row.orderId,
          competitionId: row.competitionId,
          batchTaskId,
          batchProjectId: projectId,
          batchAttachmentId: project.workbenchAttachmentIds?.certificates,
          data: {
            kind: "certificates",
            pdfPage: row.record?.data.pdfPage,
            pdfPageId: row.record?.data.pdfPageId,
            purchase: row.record?.data.purchase ?? null,
            previousPurchase: row.record?.data.previousPurchase,
          },
        })
      )
    )
    return batchTaskId
  },
})

async function complete(
  ctx: MutationCtx,
  taskId: Id<"tasks">,
  actor: Id<"users">,
  status: "done" | "awaiting-review" = "done"
) {
  const changes = await requestTaskStatusChange(ctx, taskId, status)
  await scheduleTaskStatusNotifications(ctx, changes, actor)
}

async function finishBatch(
  ctx: MutationCtx,
  batchTaskId: Id<"tasks">,
  actor: Id<"users">
) {
  const members = await loadBatchMembership(ctx, batchTaskId)
  if (members.length > MAX_BATCH_SIZE) return "blocked"
  const pending = await Promise.all(
    members.map(async (member) => {
      const task = await ctx.db.get("tasks", member.taskId)
      if (
        task?.root.type !== "competitions" ||
        task.root.id !== member.competitionId ||
        task.status === "cancelled" ||
        (task.status === "done" && member.data.purchase !== null)
      )
        return false
      const [competition, parent] = await Promise.all([
        liveCompetition(ctx, member.competitionId),
        task.parent.type === "tasks"
          ? ctx.db.get("tasks", task.parent.id)
          : null,
      ])
      return competition !== null && parent?.status !== "cancelled"
    })
  )
  if (pending.some(Boolean)) return "pending"
  const batch = await ctx.db.get("tasks", batchTaskId)
  if (!batch || isTerminalComplete(batch.status)) return "closed"
  // The coordination task is ordinary project work and may have gained its own reviewers.
  const view = await buildTaskStatusViewWithFlowPosition(
    new TaskStatusLoader(ctx),
    batch
  )
  const next = view.statusOptions.find(
    (status) => status === "done" || status === "awaiting-review"
  )
  if (!next) return batch.status === "awaiting-review" ? "review" : "blocked"
  await complete(ctx, batchTaskId, actor, next)
  return next === "done" ? "closed" : "review"
}

export const recordOrder = mutation({
  args: {
    ...selection,
    supplier: v.string(),
    reference: v.string(),
    batchTaskId: v.optional(v.id("tasks")),
  },
  returns: v.object({ openBatchTaskIds: v.array(v.id("tasks")) }),
  handler: async (
    ctx,
    { projectId, items, supplier, reference, batchTaskId }
  ) => {
    const { rows, actor } = await loadSelection(ctx, projectId, items)
    if (
      batchTaskId !== undefined &&
      !rows.every((row) => row.batch?.id === batchTaskId)
    ) {
      conflict(
        "The print batch has changed. Check its current members before recording."
      )
    }
    if (!supplier.trim() || supplier.length > 150 || reference.length > 150)
      conflict("Enter a supplier and keep both fields within 150 characters.")
    if (!rows.every((row) => row.canOrder))
      conflict(
        "Check the designs, approvals and order steps. Some competitions are no longer ready."
      )
    const purchase = {
      supplier: supplier.trim(),
      reference: normalizeNullableText(reference),
      groupId: crypto.randomUUID(),
      recorded: { by: actor, at: Date.now() },
    }
    const batches = new Set<Id<"tasks">>()
    for (const row of rows) {
      await complete(ctx, row.orderId, actor)
      if (row.batch) batches.add(row.batch.id)
      await saveData(ctx, row.recordId, {
        taskId: row.orderId,
        competitionId: row.competitionId,
        batchTaskId: row.record?.batchTaskId ?? null,
        batchProjectId: row.record?.batchProjectId ?? null,
        batchAttachmentId: row.record?.batchAttachmentId,
        batchReleased: row.record?.batchReleased,
        data: {
          kind: "certificates",
          pdfPage: row.record?.data.pdfPage,
          pdfPageId: row.record?.data.pdfPageId,
          purchase,
          previousPurchase: row.record?.data.previousPurchase,
        },
      })
    }
    const openBatchTaskIds = []
    for (const id of batches) {
      if ((await finishBatch(ctx, id, actor)) === "blocked") {
        openBatchTaskIds.push(id)
      }
    }
    return { openBatchTaskIds }
  },
})

export const setPdfPage = mutation({
  args: {
    projectId: v.id("projects"),
    item: target,
    pageNumber: v.number(),
    pageId: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { projectId, item, pageNumber, pageId }) => {
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 200) {
      conflict("Enter a whole page number between 1 and 200.")
    }
    if (pageId !== undefined && (pageId.length === 0 || pageId.length > 200))
      conflict("The Canva page ID is invalid.")
    const { rows } = await loadSelection(ctx, projectId, [item])
    const row = rows[0]
    await saveData(ctx, row.recordId, {
      taskId: row.orderId,
      competitionId: row.competitionId,
      batchTaskId: row.record?.batchTaskId ?? null,
      batchProjectId: row.record?.batchProjectId ?? null,
      batchAttachmentId: row.record?.batchAttachmentId,
      batchReleased: row.record?.batchReleased,
      data: {
        kind: "certificates",
        pdfPage: pageNumber,
        pdfPageId: pageId,
        purchase: row.record?.data.purchase ?? null,
        previousPurchase: row.record?.data.previousPurchase,
      },
    })
    return null
  },
})

// One-off backfill for competitions created before certificate templateKey values were recorded.
export const backfillTemplateKeys = internalMutation({
  args: {
    competitionIds: v.array(v.id("competitions")),
    dryRun: v.boolean(),
  },
  returns: v.number(),
  handler: async (ctx, { competitionIds, dryRun }) => {
    if (competitionIds.length > 50) {
      conflict("Backfill up to 50 competitions at a time.")
    }
    const targets = [
      { name: "Design Certificate", key: CERTIFICATE_TASK_KEYS.design },
      { name: "Certificates Ordered", key: CERTIFICATE_TASK_KEYS.order },
    ] as const
    let updated = 0
    for (const competitionId of new Set(competitionIds)) {
      const flows: Doc<"tasks">[] = []
      for await (const task of ctx.db
        .query("tasks")
        .withIndex("by_root_type_and_root_id", (q) =>
          q.eq("root.type", "competitions").eq("root.id", competitionId)
        )) {
        if (task.kind === "flow" && task.name === "Podium Certificates") {
          flows.push(task)
        }
      }
      if (flows.length !== 1) {
        conflict(
          `Expected 1 Podium Certificates flow for ${competitionId}, found ${String(flows.length)}.`
        )
      }
      const flow = flows[0]
      const children = await ctx.db
        .query("tasks")
        .withIndex("by_parent_type_and_parent_id_and_order", (q) =>
          q.eq("parent.type", "tasks").eq("parent.id", flow._id)
        )
        .take(50)
      const patches: { task: Doc<"tasks">; key: string }[] = [
        { task: flow, key: CERTIFICATE_TASK_KEYS.flow },
      ]
      for (const spec of targets) {
        const matches = children.filter(
          (task) => task.kind === "standard" && task.name === spec.name
        )
        if (matches.length !== 1) {
          conflict(
            `Expected 1 ${spec.name} task under ${flow._id}, found ${String(matches.length)}.`
          )
        }
        patches.push({ task: matches[0], key: spec.key })
      }
      for (const { task, key } of patches) {
        if (task.templateKey !== undefined) {
          if (task.templateKey !== key) {
            conflict(
              `Task ${task._id} already has unexpected templateKey ${task.templateKey}.`
            )
          }
          continue
        }
        updated += 1
        if (!dryRun) {
          await ctx.db.patch("tasks", task._id, { templateKey: key })
        }
      }
    }
    return updated
  },
})
