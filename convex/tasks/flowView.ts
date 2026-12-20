import { taskViewTaskDetails } from "@/convex/tasks/view"
import { v, type Infer } from "convex/values"

const flowViewParentSummary = v.object({
  taskId: v.id("tasks"),
  currentStepIndex: v.union(v.number(), v.null()),
})

export const taskFlowView = v.object({
  parent: flowViewParentSummary,
  steps: v.array(
    v.object({ ...taskViewTaskDetails.fields, canReopen: v.boolean() })
  ),
})

export type TaskFlowView = Infer<typeof taskFlowView>
