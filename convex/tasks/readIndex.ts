import { collectAll, type CompetitionOrProjectRef } from "@/convex/utils"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { QueryCtx } from "@/convex/_generated/server"

export function tasksByParent(
  ctx: Pick<QueryCtx, "db">,
  parent: Doc<"tasks">["parent"]
) {
  return ctx.db
    .query("tasks")
    .withIndex("by_parent_type_and_parent_id_and_order", (q) =>
      q.eq("parent.type", parent.type).eq("parent.id", parent.id)
    )
}

const MAX_DIRECT_TASKS = 200

export async function listDirectTasks(
  ctx: Pick<QueryCtx, "db">,
  parent: Doc<"tasks">["parent"]
) {
  const tasks = await tasksByParent(ctx, parent).take(MAX_DIRECT_TASKS + 1)
  return checkedDirectTasks(tasks)
}

export function checkedDirectTasks(tasks: Doc<"tasks">[]) {
  if (tasks.length > MAX_DIRECT_TASKS) {
    throw new Error(
      `Task parent has more than ${String(MAX_DIRECT_TASKS)} direct tasks`
    )
  }
  return tasks
}

export function tasksByRoot(ctx: QueryCtx, root: CompetitionOrProjectRef) {
  return ctx.db
    .query("tasks")
    .withIndex("by_root_type_and_root_id", (q) =>
      q.eq("root.type", root.type).eq("root.id", root.id)
    )
}

export function tasksByPhase(ctx: QueryCtx, phaseId: Id<"phases">) {
  return ctx.db
    .query("tasks")
    .withIndex(
      "by_rootPhase_id_and_status_and_statusIntent_status_and_dueDate",
      (q) => q.eq("rootPhase.id", phaseId)
    )
}

export function listTasksForPhases(
  ctx: QueryCtx,
  phaseIds: ReadonlySet<Id<"phases">>
) {
  return forPhases(phaseIds, (id) => tasksByPhase(ctx, id).collect())
}

export function listOwnedTasks(
  ctx: QueryCtx,
  owner: NonNullable<Doc<"tasks">["owner"]>
) {
  return ctx.db
    .query("tasks")
    .withIndex("by_owner_type_and_owner_id", (q) =>
      q.eq("owner.type", owner.type).eq("owner.id", owner.id)
    )
    .collect()
}

export async function loadStatusRelations(ctx: QueryCtx) {
  const [taskReviewers, taskReviewOverrides, taskBlockers] = await Promise.all([
    collectAll(ctx, "taskReviewers"),
    collectAll(ctx, "taskReviewOverrides"),
    collectAll(ctx, "taskBlockers"),
  ])
  return { taskReviewers, taskReviewOverrides, taskBlockers }
}

export async function taskIndexesReady(ctx: QueryCtx) {
  return (
    (await ctx.db
      .query("tasks")
      .withIndex("by_readIndexVersion", (q) =>
        q.eq("readIndexVersion", undefined)
      )
      .first()) === null
  )
}

export async function assignedPhaseIds(ctx: QueryCtx, userId: Id<"users">) {
  const assignments = await ctx.db
    .query("taskAssignees")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .collect()
  return new Set(assignments.map((row) => row.phaseId))
}

export function hasIndexedRelations(tasks: Doc<"tasks">[]) {
  return tasks.every((task) => task.readIndexVersion === 1)
}

async function forPhases<T>(
  phaseIds: ReadonlySet<Id<"phases">>,
  read: (phaseId: Id<"phases">) => Promise<T[]>
) {
  return (await Promise.all([...phaseIds].map(read))).flat()
}

export async function loadPhaseReviews(
  ctx: QueryCtx,
  phaseIds: ReadonlySet<Id<"phases">>
) {
  const [taskReviewers, taskReviewOverrides] = await Promise.all([
    forPhases(phaseIds, (id) =>
      ctx.db
        .query("taskReviewers")
        .withIndex("by_phaseId", (q) => q.eq("phaseId", id))
        .collect()
    ),
    forPhases(phaseIds, (id) =>
      ctx.db
        .query("taskReviewOverrides")
        .withIndex("by_phaseId", (q) => q.eq("phaseId", id))
        .collect()
    ),
  ])
  return { taskReviewers, taskReviewOverrides }
}

export async function loadPhaseStatusRelations(
  ctx: QueryCtx,
  phaseIds: ReadonlySet<Id<"phases">>
) {
  const [reviews, taskBlockers] = await Promise.all([
    loadPhaseReviews(ctx, phaseIds),
    forPhases(phaseIds, (id) =>
      ctx.db
        .query("taskBlockers")
        .withIndex("by_blockedPhaseId", (q) => q.eq("blockedPhaseId", id))
        .collect()
    ),
  ])
  return { ...reviews, taskBlockers }
}

export async function loadPhaseRelations(
  ctx: QueryCtx,
  phaseIds: ReadonlySet<Id<"phases">>
) {
  const [relations, assignments] = await Promise.all([
    loadPhaseStatusRelations(ctx, phaseIds),
    forPhases(phaseIds, (id) =>
      ctx.db
        .query("taskLabelAssignments")
        .withIndex("by_phaseId", (q) => q.eq("phaseId", id))
        .collect()
    ),
  ])
  return { ...relations, preloadedLabels: { assignments, labels: [] } }
}

export async function loadBoardPhaseRelations(
  ctx: QueryCtx,
  phaseIds: ReadonlySet<Id<"phases">>
) {
  const [relations, outgoing] = await Promise.all([
    loadPhaseRelations(ctx, phaseIds),
    forPhases(phaseIds, (id) =>
      ctx.db
        .query("taskBlockers")
        .withIndex("by_blockingPhaseId", (q) => q.eq("blockingPhaseId", id))
        .collect()
    ),
  ])
  return {
    ...relations,
    blockingTaskIds: new Set(outgoing.map((edge) => edge.blockingTaskId)),
  }
}
