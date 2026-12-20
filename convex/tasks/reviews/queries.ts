import { query } from "@/convex/_generated/server"
import { previewReviewChangeImpact } from "@/convex/tasks/reviews/preview"
import { reviewPreviewOperation } from "@/convex/tasks/reviews/validators"
import { requireTaskManageAccess } from "@/convex/tasks/access"
import { v } from "convex/values"

export const previewFlowReopenForReviewChange = query({
  args: {
    taskId: v.id("tasks"),
    operation: reviewPreviewOperation,
  },
  handler: async (ctx, args) => {
    const { task } = await requireTaskManageAccess(ctx, args.taskId)
    return await previewReviewChangeImpact(ctx, task, args.operation)
  },
})
