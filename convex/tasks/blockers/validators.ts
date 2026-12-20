import { v, type Infer } from "convex/values"
import { taskKindType } from "@/convex/tasks/kind"
import { taskStatusType } from "@/convex/tasks/status/validators"
import { publicUserValidator } from "@/convex/users/validators"

export const taskBlockersFields = {
  blockedPhaseId: v.id("phases"),
  blockingPhaseId: v.id("phases"),
  blockingTaskId: v.id("tasks"),
  blockedTaskId: v.id("tasks"),
}

export const taskBlockerViewTask = v.object({
  _id: v.id("tasks"),
  name: v.string(),
  effectiveStatus: taskStatusType,
  assignee: v.nullable(publicUserValidator),
})

export const taskBlockerView = v.object({
  _id: v.id("taskBlockers"),
  task: taskBlockerViewTask,
})

export const taskBlockersForTask = v.object({
  blockingMe: v.array(taskBlockerView),
  blockedByMe: v.array(taskBlockerView),
})

export const potentialBlockerTask = v.object({
  _id: v.id("tasks"),
  name: v.string(),
  kind: taskKindType,
  status: taskStatusType,
})

export type TaskBlockerView = Infer<typeof taskBlockerView>
export type TaskBlockersForTask = Infer<typeof taskBlockersForTask>
export type PotentialBlockerTask = Infer<typeof potentialBlockerTask>
