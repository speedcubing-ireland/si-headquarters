import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server"
import {
  buildTaskStatusView,
  type TaskStatusLoader,
} from "@/convex/tasks/status/resolver"
import { isTerminalComplete } from "@/convex/tasks/status/rules"
import { cachedReader, groupBy } from "@/convex/utils"
import { ConvexError } from "convex/values"

const MAX_TASK_BLOCKERS = 50
type BlockerReadCtx = Pick<QueryCtx, "db">

export function incomingBlockers(ctx: BlockerReadCtx, taskId: Id<"tasks">) {
  return ctx.db
    .query("taskBlockers")
    .withIndex("by_blockedTaskId_and_blockingTaskId", (q) =>
      q.eq("blockedTaskId", taskId)
    )
}

export function outgoingBlockers(ctx: BlockerReadCtx, taskId: Id<"tasks">) {
  return ctx.db
    .query("taskBlockers")
    .withIndex("by_blockingTaskId_and_blockedTaskId", (q) =>
      q.eq("blockingTaskId", taskId)
    )
}

function checkBlockerLimit(count: number) {
  if (count > MAX_TASK_BLOCKERS)
    throw new ConvexError({
      message: `A task can have at most ${String(MAX_TASK_BLOCKERS)} blockers or blocked tasks`,
    })
}

export async function listBlockerEdges(
  ctx: BlockerReadCtx,
  blockedTaskId: Id<"tasks">,
  blockingTaskId = blockedTaskId
) {
  const [incoming, outgoing] = await Promise.all([
    incomingBlockers(ctx, blockedTaskId).take(MAX_TASK_BLOCKERS + 1),
    outgoingBlockers(ctx, blockingTaskId).take(MAX_TASK_BLOCKERS + 1),
  ])
  checkBlockerLimit(Math.max(incoming.length, outgoing.length))
  return { incoming, outgoing }
}

interface BlockerEndpoint {
  taskId: Id<"tasks">
  phaseId: Id<"phases">
}

export async function insertBlocker(
  ctx: MutationCtx,
  blocked: BlockerEndpoint,
  blocking: BlockerEndpoint
) {
  if (blocked.taskId === blocking.taskId)
    throw new Error("A task cannot block itself")
  const { incoming, outgoing } = await listBlockerEdges(
    ctx,
    blocked.taskId,
    blocking.taskId
  )
  const existing = incoming.find(
    (edge) => edge.blockingTaskId === blocking.taskId
  )
  if (existing) return existing._id
  checkBlockerLimit(Math.max(incoming.length, outgoing.length) + 1)
  return await ctx.db.insert("taskBlockers", {
    blockedTaskId: blocked.taskId,
    blockedPhaseId: blocked.phaseId,
    blockingTaskId: blocking.taskId,
    blockingPhaseId: blocking.phaseId,
  })
}

export function createOpenBlockerReader(
  ctx: QueryCtx,
  loader: TaskStatusLoader,
  edges?: Doc<"taskBlockers">[]
) {
  const byTask = edges && groupBy(edges, (edge) => edge.blockedTaskId)
  const openName = cachedReader(async (taskId: Id<"tasks">) => {
    const task = await loader.getTask(taskId)
    if (!task) return null
    const view = await buildTaskStatusView(loader, task)
    return isTerminalComplete(view.effectiveStatus) ? null : task.name
  })

  return async (taskId: Id<"tasks">) => {
    const incoming = byTask
      ? (byTask.get(taskId) ?? [])
      : await incomingBlockers(ctx, taskId).take(MAX_TASK_BLOCKERS + 1)
    checkBlockerLimit(incoming.length)
    if (!byTask) incoming.sort((a, b) => a._creationTime - b._creationTime)
    const names = await Promise.all(
      incoming.map((edge) => openName(edge.blockingTaskId))
    )
    return names.filter((name) => name !== null)
  }
}
