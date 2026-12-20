import type { Id } from "@/convex/_generated/dataModel"
import type { MutationCtx } from "@/convex/_generated/server"

// A reopened milestone can retain evidence of earlier work without treating it
// as evidence for a later manual completion.
export async function retireWorkbenchCompletionEvidence(
  ctx: MutationCtx,
  taskId: Id<"tasks">
) {
  const entry = await ctx.db
    .query("taskWorkbenchData")
    .withIndex("by_taskId", (q) => q.eq("taskId", taskId))
    .unique()
  if (!entry || entry.data.purchase === null) return
  await ctx.db.patch("taskWorkbenchData", entry._id, {
    data: {
      ...entry.data,
      previousPurchase: entry.data.purchase,
      purchase: null,
    },
  })
}

// Cancellation abandons the plan. Completing a task only hides it until reopened.
export async function releaseWorkbenchTaskReservations(
  ctx: MutationCtx,
  taskId: Id<"tasks">
) {
  // A workbench plan may contain at most 20 members. Use a small, shared safety
  // ceiling rather than letting an unexpected relation roll back task status.
  const entries = await ctx.db
    .query("taskWorkbenchData")
    .withIndex("by_batchTaskId", (q) => q.eq("batchTaskId", taskId))
    .take(100)
  if (
    !entries.length ||
    (await ctx.db.get("tasks", taskId))?.status !== "cancelled"
  )
    return
  for (const entry of entries) {
    await ctx.db.patch("taskWorkbenchData", entry._id, {
      batchTaskId: null,
      batchProjectId: null,
      batchAttachmentId: undefined,
    })
  }
}
