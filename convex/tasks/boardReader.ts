import { teamSummary } from "@/convex/teams/validators"
import {
  deriveDependencyStatuses,
  taskDependencyStatusType,
} from "@/convex/tasks/blockers/dependency"
import { cachedReader, objectRef } from "@/convex/utils"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { QueryCtx } from "@/convex/_generated/server"
import { inlineParentOf, taskInlineRow } from "@/convex/tasks/inlineRow"
import {
  buildSubtasksWithStatusViews,
  buildTaskStatusView,
  type TaskWithStatusView,
} from "@/convex/tasks/status/resolver"
import { createTaskReader, type TaskRelations } from "@/convex/tasks/view"
import type { TaskStatus } from "@/convex/tasks/status/validators"
import { v, type Infer } from "convex/values"

export const taskBoardRoot = v.union(
  v.object({
    ...objectRef("competitions").fields,
    name: v.string(),
    year: v.nullable(v.number()),
  }),
  v.object({ ...objectRef("projects").fields, name: v.string() })
)

export const taskBoardRow = v.object({
  ...taskInlineRow.fields,
  root: taskBoardRoot,
  phaseId: v.id("phases"),
  phaseName: v.string(),
  dependencyStatuses: v.array(taskDependencyStatusType),
  pendingReviewerTeams: v.array(teamSummary),
})

export type TaskBoardRow = Infer<typeof taskBoardRow>
export type TaskBoardSummary = TaskWithStatusView &
  Pick<TaskBoardRow, "root" | "phaseId" | "phaseName" | "parent">

function getCompetitionYear(competition: Doc<"competitions">): number | null {
  for (const value of [competition.compDates.from, competition.compDates.to]) {
    if (value === null || value === "") continue
    const parsed = new Date(value)
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.getFullYear()
    }
  }

  const yearInName = /\b(\d{4})\b/.exec(competition.name)
  return yearInName ? Number(yearInName[1]) : null
}

export function createTaskBoardReader(
  ctx: QueryCtx,
  input: TaskRelations & {
    taskBlockers: Doc<"taskBlockers">[]
    blockingTaskIds?: ReadonlySet<Id<"tasks">>
    tasks: Doc<"tasks">[]
    selectedTaskIds: ReadonlySet<Id<"tasks">>
    phases: Doc<"phases">[]
    competitions: Doc<"competitions">[]
    projects: Doc<"projects">[]
  }
) {
  const { phases, competitions, projects } = input

  const tasks = [...input.tasks].sort(
    (a, b) => a._creationTime - b._creationTime || a._id.localeCompare(b._id)
  )
  const taskById = new Map(tasks.map((task) => [task._id, task]))
  const phaseById = new Map(phases.map((phase) => [phase._id, phase]))
  const roots = new Map<Doc<"tasks">["root"]["id"], TaskBoardRow["root"]>()
  for (const competition of competitions) {
    roots.set(competition._id, {
      type: "competitions",
      id: competition._id,
      name: competition.name,
      year: getCompetitionYear(competition),
    })
  }
  for (const { _id, name } of projects) {
    roots.set(_id, { type: "projects", id: _id, name })
  }
  const {
    loader: statusLoader,
    hydrateTaskDetails,
    getOpenBlockers,
    getPendingReviewerTeams,
  } = createTaskReader(ctx, tasks, input)
  const childrenOf = cachedReader(async (parent: Doc<"tasks">) => {
    const children = await buildSubtasksWithStatusViews(statusLoader, parent)
    return new Map(children.map((child) => [child.task._id, child]))
  })

  async function getSummaries({
    effectiveStatuses,
  }: {
    effectiveStatuses?: TaskStatus[]
  } = {}): Promise<TaskBoardSummary[]> {
    const rows = await Promise.all(
      tasks
        .filter((task) => input.selectedTaskIds.has(task._id))
        .map(async (task) => {
          const parent =
            task.parent.type === "tasks"
              ? taskById.get(task.parent.id)
              : undefined
          if (task.parent.type === "tasks" && !parent)
            throw new Error("Task parent missing from board context")
          const statusView = parent
            ? (await childrenOf(parent)).get(task._id)?.statusView
            : await buildTaskStatusView(statusLoader, task)
          if (!statusView)
            throw new Error("Task missing from parent in board context")
          if (
            effectiveStatuses !== undefined &&
            !effectiveStatuses.includes(statusView.effectiveStatus)
          )
            return null
          const root = roots.get(task.root.id)
          const phase = phaseById.get(task.rootPhase.id)
          if (!root || !phase)
            throw new Error("Missing task root or phase in board context")

          return {
            task,
            statusView,
            root,
            phaseId: phase._id,
            phaseName: phase.name,
            parent: inlineParentOf(parent),
          }
        })
    )
    return rows.filter((row) => row !== null)
  }

  async function hydrateRows(
    rows: readonly TaskBoardSummary[]
  ): Promise<TaskBoardRow[]> {
    const blocking =
      input.blockingTaskIds ??
      new Set(input.taskBlockers.map((edge) => edge.blockingTaskId))
    return await Promise.all(
      rows.map(async ({ task, statusView, ...context }) => {
        const children = statusView.progress.total
          ? [...(await childrenOf(task)).values()]
          : []
        const [details, pendingReviewerTeams] = await Promise.all([
          hydrateTaskDetails({ task, statusView }, children),
          getPendingReviewerTeams(task._id),
        ])
        return {
          ...context,
          ...details,
          pendingReviewerTeams,
          dependencyStatuses: deriveDependencyStatuses(
            {
              isBlocked: details.openBlockers.length > 0,
              hasDependents: blocking.has(task._id),
            },
            statusView.effectiveStatus
          ),
        }
      })
    )
  }

  return { getSummaries, hydrateRows, getOpenBlockers }
}
