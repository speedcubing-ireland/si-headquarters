import type { Doc } from "@/convex/_generated/dataModel"
import { taskViewTaskDetails } from "@/convex/tasks/view"
import { v, type Infer } from "convex/values"

export const inlineParent = v.nullable(
  v.object({ id: v.id("tasks"), name: v.string() })
)

export const taskInlineRow = v.object({
  ...taskViewTaskDetails.fields,
  parent: inlineParent,
})

export type TaskInlineRow = Infer<typeof taskInlineRow>

export function inlineParentOf(parent?: Doc<"tasks">) {
  return parent ? { id: parent._id, name: parent.name } : null
}
