import { v, type Infer } from "convex/values"
import { isTerminalComplete } from "@/convex/tasks/status/rules"
import type { TaskStatus } from "@/convex/tasks/status/validators"

export const taskDependencyStatusType = v.union(
  v.literal("blocking"),
  v.literal("blocked"),
  v.literal("no-dependencies")
)

export type TaskDependencyStatus = Infer<typeof taskDependencyStatusType>

export function deriveDependencyStatuses(
  { isBlocked, hasDependents }: { isBlocked: boolean; hasDependents: boolean },
  effectiveStatus: TaskStatus
): TaskDependencyStatus[] {
  const isBlocking = !isTerminalComplete(effectiveStatus) && hasDependents

  if (!isBlocked && !isBlocking) return ["no-dependencies"]

  const statuses: TaskDependencyStatus[] = []
  if (isBlocked) statuses.push("blocked")
  if (isBlocking) statuses.push("blocking")
  return statuses
}
