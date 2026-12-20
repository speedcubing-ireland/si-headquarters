import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { QueryCtx, MutationCtx } from "@/convex/_generated/server"
import type { Infer } from "convex/values"
import type {
  TaskReviewerRef,
  taskReviewStateSummary,
} from "@/convex/tasks/reviews/validators"

type ReviewReadCtx = Pick<QueryCtx, "db">

const MAX_TASK_REVIEWERS = 100

export type TaskReviewState = Infer<typeof taskReviewStateSummary>

export interface TaskReviewParts {
  reviewers: Doc<"taskReviewers">[]
  override: Doc<"taskReviewOverrides"> | null
}

export function reviewerMatchesPrincipal(
  reviewer: TaskReviewerRef,
  userId: Id<"users">,
  teamIds: ReadonlySet<Id<"teams">>
): boolean {
  if (reviewer.type === "users") return reviewer.id === userId
  return teamIds.has(reviewer.id)
}

export function pendingReviewerTeamIds(parts: TaskReviewParts): Id<"teams">[] {
  if (parts.override) return []
  const ids: Id<"teams">[] = []
  for (const row of parts.reviewers) {
    if (row.approvedAt !== null) continue
    if (row.reviewer.type !== "teams") continue
    ids.push(row.reviewer.id)
  }
  return ids
}

export async function getTaskReviewParts(
  ctx: ReviewReadCtx,
  taskId: Id<"tasks">
): Promise<TaskReviewParts> {
  const [reviewers, override] = await Promise.all([
    getTaskReviewers(ctx, taskId),
    getTaskReviewOverride(ctx, taskId),
  ])
  return { reviewers, override }
}

export async function getTaskReviewers(
  ctx: ReviewReadCtx,
  taskId: Id<"tasks">
): Promise<Doc<"taskReviewers">[]> {
  const reviewers = await ctx.db
    .query("taskReviewers")
    .withIndex("by_taskId", (q) => q.eq("taskId", taskId))
    .take(MAX_TASK_REVIEWERS + 1)

  return checkedReviewers(reviewers)
}

export function checkedReviewers(reviewers: Doc<"taskReviewers">[]) {
  if (reviewers.length > MAX_TASK_REVIEWERS) {
    throw new Error(
      `Task has more than ${String(MAX_TASK_REVIEWERS)} reviewers`
    )
  }

  return reviewers
}

export async function insertTaskReviewers(
  ctx: MutationCtx,
  taskId: Id<"tasks">,
  phaseId: Id<"phases">,
  reviewers: TaskReviewerRef[]
) {
  const distinct = new Map(reviewers.map((reviewer) => [reviewer.id, reviewer]))
  for (const reviewer of distinct.values()) {
    await ctx.db.insert("taskReviewers", {
      taskId,
      phaseId,
      reviewer,
      approvedAt: null,
      approvedBy: null,
    })
  }
}

export async function getTaskReviewer(
  ctx: ReviewReadCtx,
  taskId: Id<"tasks">,
  reviewer: TaskReviewerRef
): Promise<Doc<"taskReviewers"> | null> {
  return await ctx.db
    .query("taskReviewers")
    .withIndex("by_reviewer_type_and_reviewer_id_and_taskId", (q) =>
      q
        .eq("reviewer.type", reviewer.type)
        .eq("reviewer.id", reviewer.id)
        .eq("taskId", taskId)
    )
    .unique()
}

export async function getTaskReviewOverride(
  ctx: ReviewReadCtx,
  taskId: Id<"tasks">
): Promise<Doc<"taskReviewOverrides"> | null> {
  return await ctx.db
    .query("taskReviewOverrides")
    .withIndex("by_taskId", (q) => q.eq("taskId", taskId))
    .unique()
}

export function buildTaskReviewState({
  reviewers,
  override,
}: TaskReviewParts): TaskReviewState {
  return summarizeReviews(reviewers, override !== null)
}

export function summarizeReviews(
  reviewers: readonly Pick<Doc<"taskReviewers">, "approvedAt">[],
  isOverridden: boolean
): TaskReviewState {
  const hasReviews = reviewers.length > 0

  if (isOverridden) {
    return {
      status: "approved",
      hasReviews,
      hasPendingReviews: false,
      isApproved: true,
      isOverridden: true,
    }
  }

  const hasPendingReviews = reviewers.some(
    (reviewer) => reviewer.approvedAt === null
  )
  const isApproved = hasReviews && !hasPendingReviews

  return {
    status: !hasReviews ? "not-required" : isApproved ? "approved" : "pending",
    hasReviews,
    hasPendingReviews,
    isApproved,
    isOverridden: false,
  }
}
