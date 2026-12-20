import type { Doc, Id } from "@/convex/_generated/dataModel"

import { publicUserValidator, type PublicUser } from "@/convex/users/validators"
import { v, type Infer } from "convex/values"

export const taskViewAssignees = v.object({
  mode: v.union(
    v.literal("none"),
    v.literal("assignable"),
    v.literal("assigned")
  ),
  userIds: v.array(v.id("users")),
  users: v.array(publicUserValidator),
})

export type TaskViewAssignees = Infer<typeof taskViewAssignees>
type TaskAssigneeIds = Doc<"tasks">["assigneeIds"]

export function normalizeTaskAssigneeIds(assigneeIds: TaskAssigneeIds) {
  if (!Array.isArray(assigneeIds)) return assigneeIds
  return assigneeIds.length ? [...new Set(assigneeIds)] : null
}

export function concreteAssigneeIds(
  assigneeIds: TaskAssigneeIds
): Id<"users">[] {
  return Array.isArray(assigneeIds) ? assigneeIds : []
}

export function toTaskViewAssignees(
  value: TaskAssigneeIds,
  users: PublicUser[] = []
): TaskViewAssignees {
  const userIds = concreteAssigneeIds(value)
  const mode =
    value === "assignable" ? "assignable" : userIds.length ? "assigned" : "none"
  return { mode, userIds, users }
}

export function isClaimableAssigneeIds(assigneeIds: TaskAssigneeIds): boolean {
  return (
    assigneeIds === "assignable" ||
    assigneeIds === null ||
    (Array.isArray(assigneeIds) && assigneeIds.length === 0)
  )
}
