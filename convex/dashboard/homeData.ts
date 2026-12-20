import { collectAll } from "@/convex/utils"
import type { QueryCtx } from "@/convex/_generated/server"
import type { Principal } from "@/convex/permissions/principal"
import {
  isCompetitionCancelled,
  isCompetitionComplete,
} from "@/convex/competitions/lifecycle"
import { listPhasesForOwnerBounded } from "@/convex/phases/model"
import { loadBoardAccess } from "@/convex/tasks/access"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import {
  tasksByRoot,
  tasksByPhase,
  taskIndexesReady,
  loadStatusRelations,
  loadPhaseStatusRelations,
} from "@/convex/tasks/readIndex"
import {
  type TaskReadAccess,
  selectTaskTrees,
  listRootAndParticipantTasks,
} from "@/convex/tasks/boardData"

// Equal index bounds prove every task in this phase is undated manual backlog.
async function futureTemplateTasks(ctx: QueryCtx, phaseId: Id<"phases">) {
  const edge = (order: "asc" | "desc") =>
    tasksByPhase(ctx, phaseId).order(order).first()
  const bounds = await Promise.all([edge("asc"), edge("desc")])
  if (
    bounds.every(
      (task) =>
        task === null ||
        (task.status === "backlog" &&
          task.statusIntent.type === "manual" &&
          task.statusIntent.status === "backlog" &&
          task.dueDate === null)
    )
  )
    return []
  return await tasksByPhase(ctx, phaseId).collect()
}

async function liveCompetitions(ctx: QueryCtx) {
  const competitions = (await collectAll(ctx, "competitions")).filter(
    (competition) => !isCompetitionCancelled(competition)
  )
  const ids = new Set(
    competitions.flatMap((competition) =>
      competition.phaseId ? [competition.phaseId] : []
    )
  )
  const phases = await Promise.all(
    [...ids].map((id) => ctx.db.get("phases", id))
  )
  const currentPhases = new Map(
    phases.filter((phase) => phase !== null).map((phase) => [phase._id, phase])
  )
  return {
    competitions: competitions.filter(
      (competition) => !isCompetitionComplete(competition, currentPhases)
    ),
    currentPhases,
  }
}

async function homeCandidates(
  ctx: QueryCtx,
  principal: Principal,
  currentPhases: ReadonlyMap<Id<"phases">, Doc<"phases">>,
  access: TaskReadAccess
) {
  async function competitionTasks(competition: Doc<"competitions">) {
    const owner = { type: "competitions", id: competition._id } as const
    const current =
      competition.phaseId && currentPhases.get(competition.phaseId)
    if (
      current?.templateKey === undefined ||
      current.owner.id !== competition._id
    )
      return { tasks: await tasksByRoot(ctx, owner).collect(), phases: [] }
    const phases = await listPhasesForOwnerBounded(ctx, owner)
    const tasks = await Promise.all(
      phases.map((phase) =>
        phase.templateKey !== undefined && phase.sortKey > current.sortKey
          ? futureTemplateTasks(ctx, phase._id)
          : tasksByPhase(ctx, phase._id).collect()
      )
    )
    return { tasks: tasks.flat(), phases }
  }

  if (!access.canReadAllTasks && !(await taskIndexesReady(ctx))) {
    const [tasks, relations] = await Promise.all([
      collectAll(ctx, "tasks"),
      loadStatusRelations(ctx),
    ])
    return {
      tasks,
      relations,
      loadedPhases: new Map<
        Id<"competitions"> | Id<"projects">,
        Doc<"phases">[]
      >(),
    }
  }
  const [{ tasks, loadedPhases }, globalRelations] = await Promise.all([
    listRootAndParticipantTasks(ctx, principal, access, competitionTasks),
    access.canReadAllTasks ? loadStatusRelations(ctx) : null,
  ])
  const relations =
    globalRelations ??
    (await loadPhaseStatusRelations(
      ctx,
      new Set(tasks.map((task) => task.rootPhase.id))
    ))
  return { tasks, loadedPhases, relations }
}

export async function loadHomeTaskData(ctx: QueryCtx, principal: Principal) {
  const [{ competitions, currentPhases }, projects, subscriptions] =
    await Promise.all([
      liveCompetitions(ctx),
      collectAll(ctx, "projects"),
      ctx.db
        .query("subscriptions")
        .withIndex("by_userId_and_object_type_and_object_id", (q) =>
          q.eq("userId", principal.userId).eq("object.type", "tasks")
        )
        .collect(),
    ])
  const access = await loadBoardAccess(ctx, principal, {
    competitions,
    projects,
  })
  const [{ tasks, loadedPhases, relations }, readable] = await Promise.all([
    homeCandidates(ctx, principal, currentPhases, access),
    access.getReadableRoots(),
  ])
  const { selected, reviews } = access.select(tasks, relations.taskReviewers)
  const owners = new Map(selected.map((task) => [task.root.id, task.root]))
  const phases = await Promise.all(
    [...owners.values()].map(
      async (owner) =>
        loadedPhases.get(owner.id) ??
        (await listPhasesForOwnerBounded(ctx, owner))
    )
  )
  return {
    boardData: {
      ...selectTaskTrees(tasks, selected),
      competitions,
      projects,
      phases: phases.flat(),
      ...relations,
    },
    readableCompetitions: readable.competitions,
    readableProjects: readable.projects,
    subscribedTaskIds: new Set(
      subscriptions.flatMap(({ object }) =>
        object.type === "tasks" ? [object.id] : []
      )
    ),
    pendingReviewTaskIds: new Set(
      reviews.filter((row) => row.approvedAt === null).map((row) => row.taskId)
    ),
  }
}
