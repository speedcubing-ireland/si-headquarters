import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server"
import {
  DEFAULT_TASK_LABELS,
  MAX_TASK_LABELS,
  TASK_LABEL_LIMIT_MESSAGE,
  normalizeTaskLabelCode,
  type TaskLabelSpec,
} from "./constants"

type TaskLabelLookupCtx = Pick<QueryCtx | MutationCtx, "db">

export async function getTaskLabelByCode(
  ctx: TaskLabelLookupCtx,
  code: string
): Promise<Doc<"taskLabels"> | null> {
  const normalizedCode = normalizeTaskLabelCode(code)
  if (normalizedCode.length === 0) return null

  return await ctx.db
    .query("taskLabels")
    .withIndex("by_code", (q) => q.eq("code", normalizedCode))
    .first()
}

async function ensureTaskLabel(
  ctx: MutationCtx,
  spec: TaskLabelSpec
): Promise<Id<"taskLabels">> {
  const existing = await getTaskLabelByCode(ctx, spec.code)
  if (!existing) return await ctx.db.insert("taskLabels", spec)
  if (existing.name !== spec.name || existing.color !== spec.color)
    await ctx.db.patch("taskLabels", existing._id, {
      name: spec.name,
      color: spec.color,
    })
  return existing._id
}

export async function ensureDefaultTaskLabels(ctx: MutationCtx) {
  const entries = await Promise.all(
    DEFAULT_TASK_LABELS.map(
      async (spec) => [spec.code, await ensureTaskLabel(ctx, spec)] as const
    )
  )
  return new Map(entries)
}

export async function requireTaskLabels(
  ctx: MutationCtx,
  ids: Id<"taskLabels">[]
) {
  const distinct = new Set(ids)
  if (distinct.size > MAX_TASK_LABELS) throw new Error(TASK_LABEL_LIMIT_MESSAGE)
  const labels = await Promise.all(
    [...distinct].map((id) => ctx.db.get("taskLabels", id))
  )
  if (labels.includes(null)) throw new Error("Task label not found")
  return distinct
}

export async function insertTaskLabels(
  ctx: MutationCtx,
  taskId: Id<"tasks">,
  phaseId: Id<"phases">,
  labelIds: ReadonlySet<Id<"taskLabels">>
) {
  for (const labelId of labelIds) {
    await ctx.db.insert("taskLabelAssignments", { taskId, labelId, phaseId })
  }
}
