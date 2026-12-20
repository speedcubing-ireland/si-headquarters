import { ConvexError } from "convex/values"
import { requireScopedObjectForUpdate } from "@/convex/access/scopedObject"
import { throwForbidden } from "@/convex/errors"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server"
import {
  canPerform,
  requirePrincipal,
  type Principal,
} from "@/convex/permissions/principal"
import { canReadProject, canUpdateProject } from "@/convex/projects/access"
import { loadTaskRootDocs } from "@/convex/tasks/hierarchy"
import { concreteAssigneeIds } from "@/convex/tasks/assignees"
import {
  getTaskReviewers,
  reviewerMatchesPrincipal,
} from "@/convex/tasks/reviews/reviewState"

type DbCtx = QueryCtx | MutationCtx
type TaskAccessLevel = "read" | "manage"

export interface TaskAccess {
  principal: Principal
  task: Doc<"tasks">
  rootCompetition: Doc<"competitions"> | null
  rootProject: Doc<"projects"> | null
}

function throwTaskNotFound(): never {
  throw new ConvexError({
    code: "NOT_FOUND",
    message: "Task not found",
  })
}

export function isTaskOwnerOrAssignee(
  task: Doc<"tasks">,
  userId: Id<"users">,
  teamIds: ReadonlySet<Id<"teams">>
) {
  return (
    concreteAssigneeIds(task.assigneeIds).includes(userId) ||
    (task.owner !== null &&
      reviewerMatchesPrincipal(task.owner, userId, teamIds))
  )
}

interface BoardRoots {
  competitions: Doc<"competitions">[]
  projects: Doc<"projects">[]
}

async function loadReadableRoots(
  ctx: DbCtx,
  principal: Principal,
  input: BoardRoots
) {
  const readableCompetitions = input.competitions.filter((competition) =>
    canPerform(principal, "read", "Competition", competition)
  )
  const projectAccess = await Promise.all(
    input.projects.map(async (project) =>
      (await canReadProject(ctx, principal, project)) ? project : null
    )
  )
  const readableProjects = projectAccess.filter((project) => project !== null)
  return { competitions: readableCompetitions, projects: readableProjects }
}

export async function loadBoardAccess(
  ctx: DbCtx,
  principal: Principal,
  input: BoardRoots
) {
  const readable = canPerform(principal, "manage", "Task")
    ? null
    : await loadReadableRoots(ctx, principal, input)
  const taskRoots = readable ?? input
  const { userId, teamIds } = principal
  const roots = new Set(
    [...input.competitions, ...input.projects].map((root) => root._id)
  )
  const canReadAllTasks =
    taskRoots.competitions.length === input.competitions.length &&
    taskRoots.projects.length === input.projects.length

  function select(
    candidates: Doc<"tasks">[],
    reviewers: Doc<"taskReviewers">[]
  ) {
    const reviews = reviewers.filter(({ reviewer }) =>
      reviewerMatchesPrincipal(reviewer, userId, teamIds)
    )
    if (canReadAllTasks) {
      return {
        selected: candidates.filter((task) => roots.has(task.root.id)),
        reviews,
      }
    }
    const readableRoots = new Set(
      [...taskRoots.competitions, ...taskRoots.projects].map((root) => root._id)
    )
    const reviewIds = new Set(reviews.map((row) => row.taskId))
    const selected = candidates.filter(
      (task) =>
        roots.has(task.root.id) &&
        (readableRoots.has(task.root.id) ||
          isTaskOwnerOrAssignee(task, userId, teamIds) ||
          reviewIds.has(task._id))
    )
    return { selected, reviews }
  }
  return {
    select,
    canReadAllTasks,
    taskRoots,
    getReadableRoots: async () =>
      readable ?? (await loadReadableRoots(ctx, principal, input)),
  }
}

type TaskRoots = Pick<TaskAccess, "rootCompetition" | "rootProject">

async function loadTaskRoots(ctx: DbCtx, task: Doc<"tasks">) {
  const { competition: rootCompetition, project: rootProject } =
    await loadTaskRootDocs(ctx, task)

  if (task.root.type === "competitions" && rootCompetition === null) {
    throw new ConvexError({
      code: "NOT_FOUND",
      message: "Task competition not found",
    })
  }

  if (task.root.type === "projects" && rootProject === null) {
    throw new ConvexError({
      code: "NOT_FOUND",
      message: "Task project not found",
    })
  }

  return { rootCompetition, rootProject }
}

export async function canManageTaskWithRoots(
  ctx: DbCtx,
  principal: Principal,
  { rootCompetition, rootProject }: TaskRoots
) {
  return (
    canPerform(principal, "manage", "Task") ||
    (rootCompetition !== null &&
      canPerform(principal, "update", "Competition", rootCompetition)) ||
    (rootProject !== null &&
      (await canUpdateProject(ctx, principal, rootProject)))
  )
}

async function canReadTaskWithRoots(
  ctx: DbCtx,
  task: Doc<"tasks">,
  principal: Principal,
  { rootCompetition, rootProject }: TaskRoots
) {
  const { userId, teamIds } = principal
  if (
    canPerform(principal, "manage", "Task") ||
    isTaskOwnerOrAssignee(task, userId, teamIds) ||
    (rootCompetition &&
      canPerform(principal, "read", "Competition", rootCompetition)) ||
    (rootProject && (await canReadProject(ctx, principal, rootProject)))
  )
    return true

  const reviewers = await getTaskReviewers(ctx, task._id)
  return reviewers.some(({ reviewer }) =>
    reviewerMatchesPrincipal(reviewer, userId, teamIds)
  )
}

export async function canReadTask(
  ctx: DbCtx,
  task: Doc<"tasks">,
  principal: Principal
): Promise<boolean> {
  return await canReadTaskWithRoots(
    ctx,
    task,
    principal,
    await loadTaskRoots(ctx, task)
  )
}

async function requireTaskAccess(
  ctx: DbCtx,
  taskId: Id<"tasks">,
  level: TaskAccessLevel
): Promise<TaskAccess> {
  const [principal, task] = await Promise.all([
    requirePrincipal(ctx),
    ctx.db.get("tasks", taskId),
  ])
  if (task === null) throwTaskNotFound()

  const roots = await loadTaskRoots(ctx, task)
  const allowed =
    level === "manage"
      ? await canManageTaskWithRoots(ctx, principal, roots)
      : await canReadTaskWithRoots(ctx, task, principal, roots)
  if (!allowed) throwForbidden("You do not have access to this task.")
  return { principal, task, ...roots }
}

export async function requireTaskReadAccess(ctx: DbCtx, taskId: Id<"tasks">) {
  return await requireTaskAccess(ctx, taskId, "read")
}

export async function requireTaskManageAccess(ctx: DbCtx, taskId: Id<"tasks">) {
  return await requireTaskAccess(ctx, taskId, "manage")
}

export async function requireTaskCreationParentAccess(
  ctx: DbCtx,
  parent: Doc<"tasks">["parent"]
) {
  if (parent.type === "tasks") {
    const { principal, task } = await requireTaskManageAccess(ctx, parent.id)
    return {
      principal,
      parentTask: task,
      root: task.root,
      rootPhase: task.rootPhase,
    }
  }

  const phase = await ctx.db.get("phases", parent.id)
  if (phase === null) {
    throw new ConvexError({
      code: "NOT_FOUND",
      message: "Task parent is not available in this view",
    })
  }

  const { principal } = await requireScopedObjectForUpdate(ctx, phase.owner)
  return {
    principal,
    parentTask: null,
    root: phase.owner,
    rootPhase: { type: "phases" as const, id: phase._id },
  }
}
