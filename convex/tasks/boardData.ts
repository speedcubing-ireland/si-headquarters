import { collectAll } from "@/convex/utils"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { QueryCtx } from "@/convex/_generated/server"
import type { TaskReviewerRef } from "@/convex/tasks/reviews/validators"
import { canPerform, type Principal } from "@/convex/permissions/principal"
import { loadBoardAccess } from "@/convex/tasks/access"
import { concreteAssigneeIds } from "@/convex/tasks/assignees"
import {
  listTasksForPhases,
  listOwnedTasks,
  loadStatusRelations,
  tasksByRoot,
  tasksByPhase,
  assignedPhaseIds,
  hasIndexedRelations,
  loadBoardPhaseRelations,
  taskIndexesReady,
} from "@/convex/tasks/readIndex"

interface BoardScope {
  teamId?: Id<"teams">
  assignedToMe: boolean
  competitionId?: Id<"competitions">
  phaseId?: Id<"phases">
}

async function participantPhases(ctx: QueryCtx, principal: Principal) {
  const participants: TaskReviewerRef[] = [
    { type: "users", id: principal.userId },
  ]
  for (const id of principal.teamIds) participants.push({ type: "teams", id })
  const [ids, owned, reviews] = await Promise.all([
    assignedPhaseIds(ctx, principal.userId),
    Promise.all(participants.map((owner) => listOwnedTasks(ctx, owner))),
    Promise.all(
      participants.map((reviewer) =>
        ctx.db
          .query("taskReviewers")
          .withIndex("by_reviewer_type_and_reviewer_id_and_taskId", (q) =>
            q.eq("reviewer.type", reviewer.type).eq("reviewer.id", reviewer.id)
          )
          .collect()
      )
    ),
  ])
  for (const task of owned.flat()) ids.add(task.rootPhase.id)
  for (const { phaseId } of reviews.flat()) if (phaseId) ids.add(phaseId)
  return ids
}

export type TaskReadAccess = Awaited<ReturnType<typeof loadBoardAccess>>

export async function listRootAndParticipantTasks(
  ctx: QueryCtx,
  principal: Principal,
  access: TaskReadAccess,
  loadCompetition: (competition: Doc<"competitions">) => Promise<{
    tasks: Doc<"tasks">[]
    phases: Doc<"phases">[]
  }> = async (competition) => ({
    tasks: await tasksByRoot(ctx, {
      type: "competitions",
      id: competition._id,
    }).collect(),
    phases: [],
  })
) {
  const loadedPhases = new Map<
    Id<"competitions"> | Id<"projects">,
    Doc<"phases">[]
  >()
  const { competitions, projects } = access.taskRoots
  const [competitionGroups, projectGroups, extra] = await Promise.all([
    Promise.all(
      competitions.map(async (competition) => {
        const { tasks, phases } = await loadCompetition(competition)
        if (phases.length) loadedPhases.set(competition._id, phases)
        return tasks
      })
    ),
    Promise.all(
      projects.map((project) =>
        tasksByRoot(ctx, { type: "projects", id: project._id }).collect()
      )
    ),
    access.canReadAllTasks ? null : participantPhases(ctx, principal),
  ])
  const tasks = [...competitionGroups.flat(), ...projectGroups.flat()]
  if (extra) {
    for (const task of tasks) extra.delete(task.rootPhase.id)
    for (const phases of loadedPhases.values())
      for (const phase of phases) extra.delete(phase._id)
    tasks.push(...(await listTasksForPhases(ctx, extra)))
  }
  return { tasks, loadedPhases }
}

async function loadBoardScope(
  ctx: QueryCtx,
  userId: Id<"users">,
  scope: BoardScope
) {
  const { phaseId, competitionId, teamId, assignedToMe } = scope
  if (phaseId) return tasksByPhase(ctx, phaseId).collect()
  if (competitionId)
    return tasksByRoot(ctx, {
      type: "competitions",
      id: competitionId,
    }).collect()
  if (assignedToMe && (await taskIndexesReady(ctx))) {
    return listTasksForPhases(ctx, await assignedPhaseIds(ctx, userId))
  }
  if (teamId) {
    const owned = await listOwnedTasks(ctx, { type: "teams", id: teamId })
    return listTasksForPhases(
      ctx,
      new Set(owned.map((task) => task.rootPhase.id))
    )
  }
  return assignedToMe ? collectAll(ctx, "tasks") : null
}

async function loadAllBoardTasks(ctx: QueryCtx) {
  const [tasks, relations, assignments, labels] = await Promise.all([
    collectAll(ctx, "tasks"),
    loadStatusRelations(ctx),
    collectAll(ctx, "taskLabelAssignments"),
    collectAll(ctx, "taskLabels"),
  ])
  return {
    tasks,
    candidates: tasks,
    relations: { ...relations, preloadedLabels: { assignments, labels } },
  }
}

function matchesScope(
  task: Doc<"tasks">,
  userId: Id<"users">,
  scope: BoardScope
) {
  if (scope.competitionId && task.root.id !== scope.competitionId) return false
  if (scope.teamId && task.owner?.id !== scope.teamId) return false
  return (
    !scope.assignedToMe ||
    concreteAssigneeIds(task.assigneeIds).includes(userId)
  )
}

export function selectTaskTrees(
  tasks: Doc<"tasks">[],
  selected: Doc<"tasks">[]
) {
  const phaseIds = new Set(selected.map((task) => task.rootPhase.id))
  return {
    tasks: tasks.filter((task) => phaseIds.has(task.rootPhase.id)),
    selectedTaskIds: new Set(selected.map((task) => task._id)),
  }
}

async function loadBoardRoots(ctx: QueryCtx, candidates: Doc<"tasks">[]) {
  const competitionIds = new Set<Id<"competitions">>()
  const projectIds = new Set<Id<"projects">>()
  for (const { root } of candidates) {
    if (root.type === "competitions") competitionIds.add(root.id)
    else projectIds.add(root.id)
  }
  const [competitionDocs, projectDocs] = await Promise.all([
    Promise.all(
      [...competitionIds].map((id) => ctx.db.get("competitions", id))
    ),
    Promise.all([...projectIds].map((id) => ctx.db.get("projects", id))),
  ])
  return {
    competitions: competitionDocs.filter((doc) => doc !== null),
    projects: projectDocs.filter((doc) => doc !== null),
  }
}

async function boardSelection(
  ctx: QueryCtx,
  principal: Principal,
  scope: BoardScope
) {
  const scopedTasks = await loadBoardScope(ctx, principal.userId, scope)
  if (scopedTasks) {
    const candidates = scopedTasks.filter((task) =>
      matchesScope(task, principal.userId, scope)
    )
    const phaseIds = new Set(candidates.map((task) => task.rootPhase.id))
    const [roots, relations] = await Promise.all([
      loadBoardRoots(ctx, candidates),
      hasIndexedRelations(scopedTasks)
        ? loadBoardPhaseRelations(ctx, phaseIds)
        : loadStatusRelations(ctx),
    ])
    const access = await loadBoardAccess(ctx, principal, roots)
    return { tasks: scopedTasks, candidates, roots, access, relations }
  }

  if (canPerform(principal, "manage", "Task")) {
    const board = await loadAllBoardTasks(ctx)
    const roots = await loadBoardRoots(ctx, board.tasks)
    return {
      ...board,
      roots,
      access: await loadBoardAccess(ctx, principal, roots),
    }
  }
  const [competitions, projects] = await Promise.all([
    collectAll(ctx, "competitions"),
    collectAll(ctx, "projects"),
  ])
  const roots = { competitions, projects }
  const access = await loadBoardAccess(ctx, principal, roots)
  if (access.canReadAllTasks || !(await taskIndexesReady(ctx))) {
    return { ...(await loadAllBoardTasks(ctx)), roots, access }
  }

  const { tasks } = await listRootAndParticipantTasks(ctx, principal, access)
  const relations = await loadBoardPhaseRelations(
    ctx,
    new Set(tasks.map((task) => task.rootPhase.id))
  )
  return { tasks, candidates: tasks, roots, access, relations }
}

export async function loadTaskBoardData(
  ctx: QueryCtx,
  principal: Principal,
  scope: BoardScope
) {
  const { tasks, candidates, roots, access, relations } = await boardSelection(
    ctx,
    principal,
    scope
  )
  const { selected } = access.select(candidates, relations.taskReviewers)
  const phaseIds = new Set(selected.map((task) => task.rootPhase.id))
  const phases = await Promise.all(
    [...phaseIds].map((id) => ctx.db.get("phases", id))
  )
  return {
    ...selectTaskTrees(tasks, selected),
    ...roots,
    phases: phases.filter((doc) => doc !== null),
    ...relations,
  }
}
