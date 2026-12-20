import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { QueryCtx } from "@/convex/_generated/server"
import { createOpenBlockerReader } from "@/convex/tasks/blockers/loader"
import { pendingReviewerTeamIds } from "@/convex/tasks/reviews/reviewState"
import { taskKindType } from "@/convex/tasks/kind"
import {
  TaskStatusLoader,
  type TaskWithStatusView,
} from "@/convex/tasks/status/resolver"
import type { TaskReviewerDetailsForTask } from "@/convex/tasks/reviews/validators"
import {
  taskStatusCommandType,
  taskStatusType,
} from "@/convex/tasks/status/validators"
import { MAX_TASK_LABELS } from "@/convex/tasks/labels/constants"
import { taskLabelsFields } from "@/convex/tasks/labels/validators"
import {
  concreteAssigneeIds,
  toTaskViewAssignees,
  taskViewAssignees,
  type TaskViewAssignees,
} from "@/convex/tasks/assignees"
import { cachedReader, groupBy } from "@/convex/utils"
import { createPublicUserReader } from "@/convex/users/queries"
import { teamSummary } from "@/convex/teams/validators"
import { toTeamSummary } from "@/convex/teams/model"
import { publicUserValidator } from "@/convex/users/validators"
import { v, type Infer } from "convex/values"

export const taskViewProgress = v.object({
  total: v.number(),
  terminalComplete: v.number(),
  done: v.number(),
  cancelled: v.number(),
  incomplete: v.number(),
  percent: v.number(),
})

const taskViewStatusView = v.object({
  effectiveStatus: taskStatusType,
  isManuallyEditable: v.boolean(),
  statusOptions: v.array(taskStatusCommandType),
  progress: taskViewProgress,
})

const taskViewTask = v.object({
  _id: v.id("tasks"),
  name: v.string(),
  dueDate: v.nullable(v.string()),
  kind: taskKindType,
})

export const taskViewLabel = v.object({
  _id: v.id("taskLabels"),
  ...taskLabelsFields,
})

export const taskViewOwner = v.union(
  v.object({
    type: v.literal("users"),
    ...publicUserValidator.fields,
  }),
  v.object({
    type: v.literal("teams"),
    ...teamSummary.fields,
  }),
  v.null()
)

export const taskViewSubtaskSummaryItem = v.object({
  _id: v.id("tasks"),
  name: v.string(),
  status: taskStatusType,
})

export const taskViewTaskDetails = v.object({
  task: taskViewTask,
  labels: v.array(taskViewLabel),
  owner: taskViewOwner,
  assignees: taskViewAssignees,
  statusView: taskViewStatusView,
  openBlockers: v.array(v.string()),
  subtaskSummary: v.array(taskViewSubtaskSummaryItem),
})

export type TaskViewProgress = Infer<typeof taskViewProgress>
export type TaskViewTaskDetails = Infer<typeof taskViewTaskDetails>
export type TaskViewSubtaskSummary = Infer<typeof taskViewSubtaskSummaryItem>[]

export type TaskViewOwner = Infer<typeof taskViewOwner>
type TaskViewLabel = Infer<typeof taskViewLabel>

export function toTaskViewSubtaskSummary(
  views: TaskWithStatusView[]
): TaskViewSubtaskSummary {
  return views.map(({ task: subtask, statusView }) => ({
    _id: subtask._id,
    name: subtask.name,
    status: statusView.effectiveStatus,
  }))
}

export function toTaskViewLabel(label: Doc<"taskLabels">): TaskViewLabel {
  return {
    _id: label._id,
    code: label.code,
    name: label.name,
    color: label.color,
  }
}

export interface TaskRelations {
  taskReviewers: Doc<"taskReviewers">[]
  taskReviewOverrides: Doc<"taskReviewOverrides">[]
  taskBlockers?: Doc<"taskBlockers">[]
  preloadedLabels?: {
    assignments: Doc<"taskLabelAssignments">[]
    labels: Doc<"taskLabels">[]
  }
}

export type TaskReader = ReturnType<typeof createTaskReader>

export function createTaskReader(
  ctx: QueryCtx,
  tasks: Doc<"tasks">[] = [],
  relations?: TaskRelations,
  phaseIds: Id<"phases">[] = []
) {
  const loader = new TaskStatusLoader(ctx)
  const getOpenBlockers = createOpenBlockerReader(
    ctx,
    loader,
    relations?.taskBlockers
  )
  loader.primeTasks(tasks, phaseIds)
  if (relations) {
    const ids = tasks.map((task) => task._id)
    loader.primeReviewParts(
      ids,
      relations.taskReviewers,
      relations.taskReviewOverrides
    )
  }
  const preloadedLabels = relations?.preloadedLabels
  const labelCache = new Map<
    Id<"taskLabels">,
    Promise<Doc<"taskLabels"> | null>
  >()
  const preloadedAssignmentsByTaskId = preloadedLabels
    ? groupBy(preloadedLabels.assignments, (assignment) => assignment.taskId)
    : null
  for (const label of preloadedLabels?.labels ?? []) {
    labelCache.set(label._id, Promise.resolve(label))
  }
  const getPublicUser = createPublicUserReader(ctx)
  const getLabel = cachedReader(
    (id: Id<"taskLabels">) => ctx.db.get("taskLabels", id),
    labelCache
  )
  const getTeam = cachedReader((id: Id<"teams">) => ctx.db.get("teams", id))

  async function getLabels(taskId: Id<"tasks">): Promise<Doc<"taskLabels">[]> {
    const assignments = preloadedAssignmentsByTaskId
      ? (preloadedAssignmentsByTaskId.get(taskId) ?? [])
      : await ctx.db
          .query("taskLabelAssignments")
          .withIndex("by_taskId_and_labelId", (q) => q.eq("taskId", taskId))
          .take(MAX_TASK_LABELS + 1)

    if (assignments.length > MAX_TASK_LABELS) {
      throw new Error(`Task has more than ${String(MAX_TASK_LABELS)} labels`)
    }

    const labels = await Promise.all(
      assignments.map((assignment) => getLabel(assignment.labelId))
    )

    return labels
      .filter((label): label is Doc<"taskLabels"> => label !== null)
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  async function getOwner(
    owner: Doc<"tasks">["owner"]
  ): Promise<TaskViewOwner> {
    if (!owner) return null

    if (owner.type === "users") {
      const user = await getPublicUser(owner.id)
      return user ? { type: "users", ...user } : null
    }

    const team = await getTeam(owner.id)
    return team
      ? {
          type: "teams",
          _id: team._id,
          name: team.name,
        }
      : null
  }

  async function getAssignees(
    assigneeIds: Doc<"tasks">["assigneeIds"]
  ): Promise<TaskViewAssignees> {
    const users = await Promise.all(
      concreteAssigneeIds(assigneeIds).map(getPublicUser)
    )
    return toTaskViewAssignees(
      assigneeIds,
      users.filter((user) => user !== null)
    )
  }

  async function getPrimaryAssignee(assigneeIds: Doc<"tasks">["assigneeIds"]) {
    for (const id of concreteAssigneeIds(assigneeIds)) {
      const user = await getPublicUser(id)
      if (user) return user
    }
    return null
  }

  async function getReviewDetails(
    taskId: Id<"tasks">
  ): Promise<TaskReviewerDetailsForTask> {
    const { reviewers, override } = await loader.getReviewParts(taskId)
    const [details, overriddenBy] = await Promise.all([
      Promise.all(
        reviewers.map(async ({ _id, reviewer, approvedAt }) => ({
          _id,
          reviewer,
          approvedAt,
          approved: approvedAt !== null,
          name: (await getOwner(reviewer))?.name ?? null,
        }))
      ),
      override ? getPublicUser(override.overriddenBy) : null,
    ])
    return {
      reviewers: details,
      override: override && {
        _id: override._id,
        overriddenAt: override.overriddenAt,
        overriddenBy,
      },
    }
  }

  async function getPendingReviewerTeams(
    taskId: Id<"tasks">
  ): Promise<{ _id: Id<"teams">; name: string }[]> {
    const parts = await loader.getReviewParts(taskId)
    const teamIds = pendingReviewerTeamIds(parts)
    const teams = await Promise.all(teamIds.map((id) => getTeam(id)))
    return teams
      .filter((team): team is Doc<"teams"> => team !== null)
      .map(toTeamSummary)
  }

  async function getTaskFields(task: Doc<"tasks">) {
    const [owner, assignees, labels] = await Promise.all([
      getOwner(task.owner),
      getAssignees(task.assigneeIds),
      getLabels(task._id),
    ])
    return {
      task: {
        _id: task._id,
        name: task.name,
        dueDate: task.dueDate,
        kind: task.kind,
      },
      owner,
      assignees,
      labels: labels.map(toTaskViewLabel),
    }
  }

  async function hydrateTaskDetails(
    { task, statusView }: TaskWithStatusView,
    directSubtaskViews: TaskWithStatusView[]
  ): Promise<TaskViewTaskDetails> {
    const [fields, openBlockers] = await Promise.all([
      getTaskFields(task),
      getOpenBlockers(task._id),
    ])
    return {
      ...fields,
      statusView: {
        effectiveStatus: statusView.effectiveStatus,
        isManuallyEditable: statusView.isManuallyEditable,
        statusOptions: statusView.statusOptions,
        progress: statusView.progress,
      },
      openBlockers,
      subtaskSummary: toTaskViewSubtaskSummary(directSubtaskViews),
    }
  }

  return {
    loader,
    getPendingReviewerTeams,
    getReviewDetails,
    getOpenBlockers,
    getTaskFields,
    getPrimaryAssignee,
    hydrateTaskDetails,
  }
}
