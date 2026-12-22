import { groupBy } from "@/convex/utils"
import { listDirectTasks, checkedDirectTasks } from "@/convex/tasks/readIndex"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server"
import type { TASK_KINDS } from "@/convex/tasks/kind"
import {
  buildTaskReviewState,
  checkedReviewers,
  getTaskReviewParts,
  type TaskReviewParts,
  type TaskReviewState,
} from "@/convex/tasks/reviews/reviewState"
import {
  assertStandardStatusCommand,
  getCurrentFlowStepIndexFromTasks,
  getCurrentFlowStepIndexFromStatuses,
  getFlowChildState,
  getFlowParentStatusOptions,
  getProgress,
  getStandardStatusOptions,
  isBacklogIntent,
  isTerminalComplete,
  resolveFlowEffectiveStatus,
  resolveStandardEffectiveStatus,
  type FlowStepState,
  type TaskProgress,
  type TaskStatus,
  type TaskStatusCommand,
  type TaskStatusIntent,
} from "@/convex/tasks/status/rules"

export type StatusReadCtx = QueryCtx | MutationCtx

export type {
  FlowStepState,
  TaskProgress,
  TaskStatus,
  TaskStatusCommand,
  TaskStatusIntent,
} from "@/convex/tasks/status/rules"

export type TaskKind = (typeof TASK_KINDS)[number]
export type TaskStatusAction = "reopen"

export interface TaskStatusView {
  taskId: Id<"tasks">
  kind: TaskKind
  statusIntent: TaskStatusIntent
  effectiveStatus: TaskStatus
  isManuallyEditable: boolean
  statusOptions: TaskStatusCommand[]
  availableActions: TaskStatusAction[]
  progress: TaskProgress
  flow: {
    currentStepId: Id<"tasks"> | null
    currentStepIndex: number | null
    totalSteps: number
  } | null
  review: TaskReviewState
}

export interface TaskReopenPreview {
  willReopenFlowStep: boolean
  taskId: Id<"tasks">
  flowId: Id<"tasks"> | null
  reopenedStepId: Id<"tasks"> | null
}

export interface TaskWithStatusView {
  task: Doc<"tasks">
  statusView: TaskStatusView
}

export type TaskStatusFields = Pick<
  Doc<"tasks">,
  "kind" | "status" | "statusIntent"
>

export class TaskStatusLoader {
  private readonly ctx: StatusReadCtx
  private readonly getPendingStatus?: (
    taskId: Id<"tasks">
  ) => TaskStatusFields | undefined

  private readonly taskCache = new Map<
    Id<"tasks">,
    Promise<Doc<"tasks"> | null>
  >()
  private readonly children = new Map<
    Doc<"tasks">["parent"]["id"],
    Promise<Doc<"tasks">[]>
  >()
  private readonly reviewCache = new Map<
    Id<"tasks">,
    Promise<TaskReviewParts>
  >()

  constructor(
    ctx: StatusReadCtx,
    getPendingStatus?: (taskId: Id<"tasks">) => TaskStatusFields | undefined
  ) {
    this.ctx = ctx
    this.getPendingStatus = getPendingStatus
  }

  primeChildren(
    parentId: Doc<"tasks">["parent"]["id"],
    children: Doc<"tasks">[]
  ) {
    this.children.set(
      parentId,
      Promise.resolve(children.sort(compareTasksByOrder))
    )
    for (const task of children)
      this.taskCache.set(task._id, Promise.resolve(task))
  }

  // Priming a partial phase would cache missing children as empty lists.
  primeTasks(tasks: Doc<"tasks">[], phaseIds: Id<"phases">[] = []) {
    const groups = groupBy(tasks, (task) => task.parent.id)
    for (const id of phaseIds) if (!groups.has(id)) groups.set(id, [])
    for (const task of tasks) {
      if (!groups.has(task._id)) groups.set(task._id, [])
    }
    for (const [id, children] of groups) {
      this.primeChildren(id, children)
    }
  }

  primeReviewParts(
    taskIds: Iterable<Id<"tasks">>,
    reviewers: Doc<"taskReviewers">[],
    overrides: Doc<"taskReviewOverrides">[]
  ) {
    const reviewersByTaskId = groupBy(reviewers, (row) => row.taskId)
    const overrideByTaskId = new Map(
      overrides.map((override) => [override.taskId, override])
    )

    for (const taskId of taskIds) {
      this.reviewCache.set(
        taskId,
        Promise.resolve({
          reviewers: reviewersByTaskId.get(taskId) ?? [],
          override: overrideByTaskId.get(taskId) ?? null,
        })
      )
    }
  }

  async getTask(taskId: Id<"tasks">): Promise<Doc<"tasks"> | null> {
    let task = this.taskCache.get(taskId)
    if (!task) {
      task = this.ctx.db.get("tasks", taskId)
      this.taskCache.set(taskId, task)
    }
    const doc = await task
    return doc && this.withPendingStatus(doc)
  }

  getDirectSubtasks(taskId: Id<"tasks">) {
    return this.getChildren({ type: "tasks", id: taskId })
  }

  private async getChildren(parent: Doc<"tasks">["parent"]) {
    let children = this.children.get(parent.id)
    if (!children) {
      children = listDirectTasks(this.ctx, parent)
      this.children.set(parent.id, children)
    }
    const tasks = checkedDirectTasks(await children)
    return this.getPendingStatus
      ? tasks.map((task) => this.withPendingStatus(task))
      : tasks
  }

  private withPendingStatus(task: Doc<"tasks">) {
    const status = this.getPendingStatus?.(task._id)
    return status ? { ...task, ...status } : task
  }

  getPhaseTasks(phaseId: Id<"phases">) {
    return this.getChildren({ type: "phases", id: phaseId })
  }

  async getReviewParts(taskId: Id<"tasks">): Promise<TaskReviewParts> {
    const existing = this.reviewCache.get(taskId)
    if (existing) {
      const parts = await existing
      checkedReviewers(parts.reviewers)
      return parts
    }

    const partsPromise = getTaskReviewParts(this.ctx, taskId)
    this.reviewCache.set(taskId, partsPromise)

    return await partsPromise
  }

  async getStatusInputs(taskId: Id<"tasks">) {
    const [subtasks, review] = await Promise.all([
      this.getDirectSubtasks(taskId),
      this.getReviewState(taskId),
    ])
    return {
      subtasks,
      review,
      progress: getProgress(subtasks.map((task) => task.status)),
    }
  }

  async getReviewState(taskId: Id<"tasks">): Promise<TaskReviewState> {
    return buildTaskReviewState(await this.getReviewParts(taskId))
  }
}

function compareTasksByOrder(a: Doc<"tasks">, b: Doc<"tasks">) {
  if (a.order !== b.order) return a.order < b.order ? -1 : 1
  return a._creationTime - b._creationTime
}

export function getParentTaskId(task: Doc<"tasks">): Id<"tasks"> | null {
  return task.parent.type === "tasks" ? task.parent.id : null
}

export async function previewFlowReopenForTask(
  ctx: StatusReadCtx,
  taskId: Id<"tasks">
): Promise<TaskReopenPreview> {
  const loader = new TaskStatusLoader(ctx)
  const task = await loader.getTask(taskId)
  if (!task) throw new Error("Task not found")
  return await buildFlowReopenPreview(loader, task)
}

export async function previewFlowReopenForStatusChange(
  ctx: StatusReadCtx,
  task: Doc<"tasks">,
  requestedStatus: TaskStatusCommand
): Promise<TaskReopenPreview> {
  const loader = new TaskStatusLoader(ctx)
  const view = await buildTaskStatusViewWithFlowPosition(loader, task)
  if (
    !view.isManuallyEditable ||
    !view.statusOptions.includes(requestedStatus)
  ) {
    throw new Error(`Task status ${requestedStatus} is not available`)
  }

  if (requestedStatus === "auto" || task.kind === "flow") {
    return noFlowReopenPreview(task._id)
  }

  const { review, progress } = view
  assertStandardStatusCommand(requestedStatus, review, progress)

  const nextStatus = resolveStandardEffectiveStatus({
    intent: { type: "manual", status: requestedStatus },
    progress,
    review,
  })
  if (isTerminalComplete(nextStatus)) {
    return noFlowReopenPreview(task._id)
  }

  return await buildFlowReopenPreview(loader, task)
}

export async function buildTaskStatusView(
  loader: TaskStatusLoader,
  task: Doc<"tasks">
): Promise<TaskStatusView> {
  const { subtasks, review, progress } = await loader.getStatusInputs(task._id)

  if (task.kind === "flow" && subtasks.length > 0) {
    return getFlowTaskStatusView(task, review, progress, subtasks)
  }

  return getStandardTaskStatusView(asStandardTask(task), review, progress)
}

export async function buildTaskStatusViewWithFlowPosition(
  loader: TaskStatusLoader,
  task: Doc<"tasks">
): Promise<TaskStatusView> {
  const parent =
    task.parent.type === "tasks" ? await loader.getTask(task.parent.id) : null
  if (parent?.kind !== "flow") return buildTaskStatusView(loader, task)
  const siblings = await buildSubtasksWithStatusViews(loader, parent)
  const current = siblings.find((sibling) => sibling.task._id === task._id)
  if (!current) throw new Error("Task missing from parent")
  return current.statusView
}

export async function buildSubtasksWithStatusViews(
  loader: TaskStatusLoader,
  parentTask: Doc<"tasks">
): Promise<TaskWithStatusView[]> {
  const subtasks = await loader.getDirectSubtasks(parentTask._id)
  const statusViews = await Promise.all(
    subtasks.map((task) => buildTaskStatusView(loader, task))
  )

  if (parentTask.kind !== "flow" || subtasks.length === 0) {
    return subtasks.map((task, index) => ({
      task,
      statusView: statusViews[index],
    }))
  }

  return applyFlowPositions(parentTask, subtasks, statusViews)
}

export async function buildPhaseTaskStatusViews(
  loader: TaskStatusLoader,
  phaseId: Id<"phases">
): Promise<TaskWithStatusView[]> {
  const tasks = await loader.getPhaseTasks(phaseId)
  return await Promise.all(
    tasks.map(async (task) => ({
      task,
      statusView: await buildTaskStatusView(loader, task),
    }))
  )
}

export function getEffectiveTaskStatus(
  task: Doc<"tasks">,
  review: TaskReviewState,
  progress: TaskProgress,
  directSubtasks: Doc<"tasks">[]
): TaskStatus {
  if (task.kind === "flow" && directSubtasks.length > 0) {
    const currentStepIndex = getCurrentFlowStepIndexFromTasks(directSubtasks)
    return resolveFlowEffectiveStatus({
      currentStep: getTaskAtIndex(directSubtasks, currentStepIndex),
      intent: task.statusIntent,
      review,
    })
  }

  return resolveStandardEffectiveStatus({
    intent: task.statusIntent,
    progress,
    review,
  })
}

function getStandardTaskStatusView(
  task: Doc<"tasks">,
  review: TaskReviewState,
  progress: TaskProgress
): TaskStatusView {
  const statusIntent = task.statusIntent
  const effectiveStatus = resolveStandardEffectiveStatus({
    intent: statusIntent,
    progress,
    review,
  })

  return {
    taskId: task._id,
    kind: task.kind,
    statusIntent,
    effectiveStatus,
    isManuallyEditable: true,
    statusOptions: getStandardStatusOptions({ review, progress }),
    availableActions: isTerminalComplete(effectiveStatus) ? ["reopen"] : [],
    progress,
    flow: null,
    review,
  }
}

function getFlowTaskStatusView(
  task: Doc<"tasks">,
  review: TaskReviewState,
  progress: TaskProgress,
  directSubtasks: Doc<"tasks">[]
): TaskStatusView {
  const statusIntent = task.statusIntent
  const currentStepIndex = getCurrentFlowStepIndexFromTasks(directSubtasks)
  const currentStep = getTaskAtIndex(directSubtasks, currentStepIndex)
  const effectiveStatus = resolveFlowEffectiveStatus({
    currentStep,
    intent: statusIntent,
    review,
  })

  return {
    taskId: task._id,
    kind: "flow",
    statusIntent,
    effectiveStatus,
    isManuallyEditable: true,
    statusOptions: getFlowParentStatusOptions({
      currentStepId: currentStep?._id ?? null,
    }),
    availableActions: [],
    progress,
    flow: {
      currentStepId: currentStep?._id ?? null,
      currentStepIndex,
      totalSteps: directSubtasks.length,
    },
    review,
  }
}

function applyFlowPositions(
  parentTask: Doc<"tasks">,
  tasks: Doc<"tasks">[],
  statusViews: TaskStatusView[]
): TaskWithStatusView[] {
  const currentIndex = getCurrentFlowStepIndexFromStatuses(
    statusViews.map((view) => view.effectiveStatus)
  )
  const parentIsBacklog = isBacklogIntent(parentTask.statusIntent)

  return tasks.map((task, index) => ({
    task,
    statusView: applyFlowChildPosition(
      statusViews[index],
      getFlowChildState({
        status: statusViews[index].effectiveStatus,
        index,
        currentIndex,
      }),
      parentIsBacklog
    ),
  }))
}

function applyFlowChildPosition(
  view: TaskStatusView,
  state: FlowStepState,
  parentIsBacklog: boolean
): TaskStatusView {
  if (state === "complete") {
    return {
      ...view,
      isManuallyEditable: false,
      statusOptions: [],
      availableActions: view.kind === "flow" ? [] : ["reopen"],
    }
  }

  if (state === "future" || parentIsBacklog) {
    return {
      ...view,
      effectiveStatus: "backlog",
      isManuallyEditable: false,
      statusOptions: [],
      availableActions: [],
    }
  }

  return {
    ...view,
    statusOptions: view.statusOptions.filter((status) => status !== "backlog"),
  }
}

function asStandardTask(task: Doc<"tasks">): Doc<"tasks"> {
  return task.kind === "flow" ? { ...task, kind: "standard" } : task
}

function getTaskAtIndex(
  tasks: Doc<"tasks">[],
  index: number | null
): Doc<"tasks"> | null {
  return index === null ? null : tasks[index]
}

export async function buildFlowReopenPreview(
  loader: TaskStatusLoader,
  task: Doc<"tasks">
): Promise<TaskReopenPreview> {
  const visited = new Set<Id<"tasks">>()

  for (let currentTask: Doc<"tasks"> = task; ;) {
    if (visited.has(currentTask._id)) {
      throw new Error("Task status preview parent cycle detected")
    }
    visited.add(currentTask._id)

    const parentTaskId = getParentTaskId(currentTask)
    if (parentTaskId === null) break

    const parent = await loader.getTask(parentTaskId)
    if (!parent) break

    if (parent.kind === "flow" && isTerminalComplete(currentTask.status)) {
      const siblings = await loader.getDirectSubtasks(parent._id)
      const siblingIndex = siblings.findIndex(
        (sibling) => sibling._id === currentTask._id
      )
      const currentStepIndex = getCurrentFlowStepIndexFromTasks(siblings)
      if (
        siblingIndex !== -1 &&
        (currentStepIndex === null || siblingIndex < currentStepIndex)
      ) {
        return {
          willReopenFlowStep: true,
          taskId: task._id,
          flowId: parent._id,
          reopenedStepId: currentTask._id,
        }
      }
    }

    currentTask = parent
  }

  return noFlowReopenPreview(task._id)
}

export function noFlowReopenPreview(taskId: Id<"tasks">): TaskReopenPreview {
  return {
    willReopenFlowStep: false,
    taskId,
    flowId: null,
    reopenedStepId: null,
  }
}
