import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { QueryCtx } from "@/convex/_generated/server"
import {
  getTaskReviewParts,
  summarizeReviews,
  type TaskReviewState,
} from "@/convex/tasks/reviews/reviewState"
import type {
  ReviewPreviewOperation,
  TaskReviewerRef,
} from "@/convex/tasks/reviews/validators"
import {
  buildFlowReopenPreview,
  getEffectiveTaskStatus,
  noFlowReopenPreview,
  TaskStatusLoader,
  type TaskReopenPreview,
} from "@/convex/tasks/status/resolver"
import { getProgress, isTerminalComplete } from "@/convex/tasks/status/rules"

interface PreviewReviewer {
  approvedAt: number | null
  reviewer: TaskReviewerRef
}

interface PreviewReviewParts {
  isOverridden: boolean
  reviewers: PreviewReviewer[]
}

export async function previewReviewChangeImpact(
  ctx: QueryCtx,
  task: Doc<"tasks">,
  operation: ReviewPreviewOperation
): Promise<TaskReopenPreview> {
  const loader = new TaskStatusLoader(ctx)
  const [nextReview, subtasks] = await Promise.all([
    getPreviewReviewState(ctx, task._id, operation),
    loader.getDirectSubtasks(task._id),
  ])
  const nextStatus = getEffectiveTaskStatus(
    task,
    nextReview,
    getProgress(subtasks.map((task) => task.status)),
    subtasks
  )

  if (isTerminalComplete(nextStatus)) {
    return noFlowReopenPreview(task._id)
  }

  return await buildFlowReopenPreview(loader, task)
}

async function getPreviewReviewState(
  ctx: QueryCtx,
  taskId: Id<"tasks">,
  operation: ReviewPreviewOperation
): Promise<TaskReviewState> {
  const { reviewers, override } = await getTaskReviewParts(ctx, taskId)
  const preview = applyReviewPreview(
    {
      isOverridden: override !== null,
      reviewers,
    },
    operation
  )

  return summarizeReviews(preview.reviewers, preview.isOverridden)
}

function applyReviewPreview(
  parts: PreviewReviewParts,
  operation: ReviewPreviewOperation
): PreviewReviewParts {
  switch (operation.type) {
    case "add-reviewer":
      return {
        ...parts,
        reviewers: hasReviewer(parts.reviewers, operation.reviewer)
          ? parts.reviewers
          : [...parts.reviewers, previewReviewer(operation.reviewer)],
      }
    case "remove-reviewer":
      return {
        ...parts,
        reviewers: parts.reviewers.filter(
          (reviewer) => !sameReviewer(reviewer.reviewer, operation.reviewer)
        ),
      }
    case "approve-reviewer":
      return {
        ...parts,
        reviewers: setPreviewApproval(
          parts.reviewers,
          operation.reviewer,
          true
        ),
      }
    case "revoke-reviewer-approval":
      return {
        ...parts,
        reviewers: setPreviewApproval(
          parts.reviewers,
          operation.reviewer,
          false
        ),
      }
    case "override-approval":
      return {
        ...parts,
        isOverridden: true,
      }
    case "remove-approval-override":
      return {
        ...parts,
        isOverridden: false,
      }
  }
}

function previewReviewer(reviewer: TaskReviewerRef): PreviewReviewer {
  return {
    reviewer,
    approvedAt: null,
  }
}

function setPreviewApproval(
  reviewers: PreviewReviewer[],
  reviewer: TaskReviewerRef,
  isApproved: boolean
): PreviewReviewer[] {
  const reviewerIndex = reviewers.findIndex((candidate) =>
    sameReviewer(candidate.reviewer, reviewer)
  )

  if (reviewerIndex === -1) throw new Error("Task reviewer not found")

  return reviewers.map((candidate, index) =>
    index === reviewerIndex
      ? {
          ...candidate,
          approvedAt: isApproved ? Date.now() : null,
        }
      : candidate
  )
}

function sameReviewer(left: TaskReviewerRef, right: TaskReviewerRef) {
  return left.type === right.type && left.id === right.id
}

function hasReviewer(reviewers: PreviewReviewer[], reviewer: TaskReviewerRef) {
  return reviewers.some((candidate) =>
    sameReviewer(candidate.reviewer, reviewer)
  )
}
