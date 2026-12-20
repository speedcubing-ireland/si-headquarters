import {
  listDirectTasks,
  tasksByRoot,
  tasksByParent,
  tasksByPhase,
  hasIndexedRelations,
  loadPhaseRelations,
  loadPhaseReviews,
} from "@/convex/tasks/readIndex"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { QueryCtx } from "@/convex/_generated/server"
import { requireScopedObjectForUpdate } from "@/convex/access/scopedObject"
import { requireTaskManageAccess } from "@/convex/tasks/access"
import { taskKindType } from "@/convex/tasks/kind"
import {
  phaseSnapshot,
  phaseSnapshotValidator,
  currentPhaseProgressValidator,
  NO_CURRENT_PHASE_PROGRESS,
} from "@/convex/phases/progress"
import { phaseColor } from "@/convex/phases/validators"
import { taskParentRef, type TaskParentRef } from "@/convex/tasks/validators"
import {
  inlineParentOf,
  taskInlineRow,
  type TaskInlineRow,
} from "@/convex/tasks/inlineRow"
import {
  createTaskReader,
  type TaskReader,
  type TaskRelations,
  taskViewProgress,
} from "@/convex/tasks/view"
import {
  buildSubtasksWithStatusViews,
  buildPhaseTaskStatusViews,
  type TaskWithStatusView,
} from "@/convex/tasks/status/resolver"
import { listPhasesForOwnerBounded } from "@/convex/phases/model"
import {
  buildPhaseSortKeyById,
  countOverdueInSection,
  type OverdueContext,
} from "@/convex/tasks/overdue"
import {
  getProgress,
  isTerminalComplete,
  toPhaseProgressBuckets,
} from "@/convex/tasks/status/rules"
import { commentTargetRef, type CompetitionOrProjectRef } from "@/convex/utils"
import { v, type Infer } from "convex/values"

export const subtaskViewOwner = commentTargetRef

const subtaskViewSection = v.object({
  id: v.string(),
  phase: phaseSnapshotValidator,
  parent: taskParentRef,
  title: v.string(),
  isCurrent: v.boolean(),
  overdueCount: v.number(),
  progress: taskViewProgress,
  rows: v.array(taskInlineRow),
})

export const taskSubtaskView = v.object({
  owner: subtaskViewOwner,
  defaultParent: v.union(taskParentRef, v.null()),
  sections: v.array(subtaskViewSection),
  currentPhaseProgress: currentPhaseProgressValidator,
})

export type SubtaskViewOwner = Infer<typeof subtaskViewOwner>
export type TaskSubtaskView = Infer<typeof taskSubtaskView>

const taskCreationPhaseTarget = v.object({
  _id: v.id("phases"),
  name: v.string(),
  color: phaseColor,
  ownerName: v.string(),
})

const taskCreationTaskTarget = v.object({
  _id: v.id("tasks"),
  name: v.string(),
  kind: taskKindType,
})

const taskCreationTargetSection = v.object({
  id: v.string(),
  title: v.string(),
  phase: v.union(taskCreationPhaseTarget, v.null()),
  tasks: v.array(taskCreationTaskTarget),
})

export const taskCreationTargets = v.object({
  sections: v.array(taskCreationTargetSection),
})

export type TaskCreationTargetSection = Infer<typeof taskCreationTargetSection>

async function buildSubtaskRows(
  reader: TaskReader,
  view: TaskWithStatusView,
  children: TaskWithStatusView[],
  parent?: Doc<"tasks">
): Promise<TaskInlineRow[]> {
  const { task, statusView } = view
  const expand =
    task.kind !== "flow" && !isTerminalComplete(statusView.effectiveStatus)
  const [details, branches] = await Promise.all([
    reader.hydrateTaskDetails(view, children),
    expand
      ? Promise.all(
          children.map(async (child) =>
            buildSubtaskRows(
              reader,
              child,
              await buildSubtasksWithStatusViews(reader.loader, child.task),
              task
            )
          )
        )
      : [],
  ])
  return [
    {
      ...details,
      parent: inlineParentOf(parent),
    },
    ...branches.flat(),
  ]
}

async function buildSubtaskSection(
  reader: TaskReader,
  taskViews: TaskWithStatusView[],
  parent: TaskParentRef,
  phase: Doc<"phases"> | null,
  context: OverdueContext
): Promise<TaskSubtaskView["sections"][number]> {
  const branches = await Promise.all(
    taskViews.map(async (view) => {
      const children = await buildSubtasksWithStatusViews(
        reader.loader,
        view.task
      )
      return {
        rows: await buildSubtaskRows(reader, view, children),
        steps: view.task.kind === "flow" ? children : [],
      }
    })
  )
  const rows = branches.flatMap((branch) => branch.rows)
  const phaseId = phase?._id ?? null
  return {
    id: phase ? `phase:${phase._id}` : `task:${parent.id}:subtasks`,
    parent,
    phase: phaseSnapshot(phase),
    title: phase?.name ?? "Subtasks",
    isCurrent: phaseId !== null && phaseId === context.ownerCurrentPhaseId,
    overdueCount: countOverdueInSection(
      rows,
      branches.flatMap((branch) => branch.steps),
      {
        ...context,
        sectionPhaseId: phaseId,
      }
    ),
    progress: getProgress(rows.map((row) => row.statusView.effectiveStatus)),
    rows,
  }
}

const PRELOAD_LIMIT = 200
const MIN_CHILDREN_FOR_PHASE_READ = 16

type LoadPhaseRelations = (
  ctx: QueryCtx,
  phaseIds: ReadonlySet<Id<"phases">>
) => Promise<TaskRelations>

async function preloadTree(
  ctx: QueryCtx,
  tasks: Doc<"tasks">[],
  phaseIds: Id<"phases">[],
  loadRelations: LoadPhaseRelations = loadPhaseRelations
): Promise<TaskReader> {
  if (tasks.length > PRELOAD_LIMIT) return createTaskReader(ctx)
  const relations = hasIndexedRelations(tasks)
    ? await loadRelations(ctx, new Set(tasks.map((task) => task.rootPhase.id)))
    : undefined
  return createTaskReader(ctx, tasks, relations, phaseIds)
}

async function createPhaseReader(
  ctx: QueryCtx,
  phaseId: Id<"phases">,
  loadRelations: LoadPhaseRelations = loadPhaseRelations
) {
  const tasks = await tasksByPhase(ctx, phaseId).take(PRELOAD_LIMIT + 1)
  return await preloadTree(ctx, tasks, [phaseId], loadRelations)
}

export async function createTaskPageReader(
  ctx: QueryCtx,
  task: Doc<"tasks">,
  section: "header" | "children"
) {
  const parent =
    section === "header"
      ? task.parent
      : ({ type: "tasks", id: task._id } as const)
  if (parent.type !== "tasks" || !task.readIndexVersion)
    return createTaskReader(ctx)
  const children = await tasksByParent(ctx, parent).take(
    MIN_CHILDREN_FOR_PHASE_READ
  )
  if (children.length === MIN_CHILDREN_FOR_PHASE_READ)
    return await createPhaseReader(
      ctx,
      task.rootPhase.id,
      section === "header" ? loadPhaseReviews : loadPhaseRelations
    )
  const reader = createTaskReader(ctx)
  reader.loader.primeChildren(parent.id, children)
  return reader
}

export async function getTaskSubtaskView(
  reader: TaskReader,
  task: Doc<"tasks">,
  today: string
): Promise<TaskSubtaskView> {
  const owner = { type: "tasks", id: task._id } as const
  const taskViews = await buildSubtasksWithStatusViews(reader.loader, task)
  return {
    owner,
    defaultParent: owner,
    currentPhaseProgress: NO_CURRENT_PHASE_PROGRESS,
    sections: [
      await buildSubtaskSection(reader, taskViews, owner, null, {
        ownerCurrentPhaseId: null,
        phaseSortKeyById: new Map(),
        today,
      }),
    ],
  }
}

export async function getOwnerSubtaskView(
  ctx: QueryCtx,
  owner: CompetitionOrProjectRef,
  currentPhaseId: Id<"phases"> | null,
  today: string
): Promise<TaskSubtaskView> {
  const [phases, tasks] = await Promise.all([
    listPhasesForOwnerBounded(ctx, owner),
    tasksByRoot(ctx, owner).take(PRELOAD_LIMIT + 1),
  ])
  const shared =
    tasks.length <= PRELOAD_LIMIT
      ? await preloadTree(
          ctx,
          tasks,
          phases.map((phase) => phase._id)
        )
      : undefined
  const currentPhase = phases.find((phase) => phase._id === currentPhaseId)
  const phaseSortKeyById = buildPhaseSortKeyById(phases)
  const defaultParent =
    currentPhase === undefined
      ? null
      : { type: "phases" as const, id: currentPhase._id }
  const sections = await Promise.all(
    phases.map(async (phase) => {
      const reader = shared ?? (await createPhaseReader(ctx, phase._id))
      return await buildSubtaskSection(
        reader,
        await buildPhaseTaskStatusViews(reader.loader, phase._id),
        { type: "phases", id: phase._id },
        phase,
        { ownerCurrentPhaseId: currentPhaseId, phaseSortKeyById, today }
      )
    })
  )

  const current = sections.find((section) => section.isCurrent)
  const direct = current?.rows.filter((row) => row.parent === null) ?? []
  const blocked = direct.filter(
    (row) =>
      !isTerminalComplete(row.statusView.effectiveStatus) &&
      row.openBlockers.length > 0
  ).length
  return {
    owner,
    defaultParent,
    sections,
    currentPhaseProgress: current
      ? {
          phase: current.phase,
          progress: toPhaseProgressBuckets(
            getProgress(direct.map((row) => row.statusView.effectiveStatus)),
            blocked
          ),
        }
      : NO_CURRENT_PHASE_PROGRESS,
  }
}

function toCreationTaskTarget({ _id, name, kind }: Doc<"tasks">) {
  return { _id, name, kind }
}

async function listDirectTaskTargets(ctx: QueryCtx, parent: TaskParentRef) {
  const tasks = await listDirectTasks(ctx, parent)
  return tasks.map(toCreationTaskTarget)
}

async function buildPhaseOwnerCreationSections(
  ctx: QueryCtx,
  owner: CompetitionOrProjectRef
): Promise<TaskCreationTargetSection[]> {
  const { doc } = await requireScopedObjectForUpdate(ctx, owner)
  return await Promise.all(
    (await listPhasesForOwnerBounded(ctx, owner)).map(async (phase) => ({
      id: `phase:${phase._id}`,
      title: phase.name,
      phase: {
        _id: phase._id,
        name: phase.name,
        color: phase.color,
        ownerName: doc.name,
      },
      tasks: await listDirectTaskTargets(ctx, {
        type: "phases",
        id: phase._id,
      }),
    }))
  )
}

async function buildTaskCreationSections(
  ctx: QueryCtx,
  taskId: Id<"tasks">
): Promise<TaskCreationTargetSection[]> {
  const { task: ownerTask } = await requireTaskManageAccess(ctx, taskId)

  return [
    {
      id: `task:${ownerTask._id}:self`,
      title: ownerTask.name,
      phase: null,
      tasks: [toCreationTaskTarget(ownerTask)],
    },
    {
      id: `task:${ownerTask._id}:subtasks`,
      title: "Subtasks",
      phase: null,
      tasks: await listDirectTaskTargets(ctx, {
        type: "tasks",
        id: ownerTask._id,
      }),
    },
  ]
}

export async function listCreationTargetsForScope(
  ctx: QueryCtx,
  scope: SubtaskViewOwner
) {
  const sections =
    scope.type === "tasks"
      ? await buildTaskCreationSections(ctx, scope.id)
      : await buildPhaseOwnerCreationSections(ctx, scope)
  return { sections }
}
