import type { CompetitionOrProjectRef } from "@/convex/utils"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import { query } from "@/convex/_generated/server"
import { competitionPrimaryStart } from "@/convex/competitions/dates"
import { phaseSnapshot, phaseSnapshotValidator } from "@/convex/phases/progress"
import {
  isCompetitionSteward,
  requirePrincipalContext,
} from "@/convex/permissions/principal"
import { isProjectLead } from "@/convex/projects/access"
import {
  createTaskBoardReader,
  type TaskBoardSummary,
  taskBoardRoot,
} from "@/convex/tasks/boardReader"
import { inlineParent } from "@/convex/tasks/inlineRow"
import { loadHomeTaskData } from "@/convex/dashboard/homeData"
import { buildPhaseSortKeyById, isTaskOverdue } from "@/convex/tasks/overdue"
import { concreteAssigneeIds } from "@/convex/tasks/assignees"
import type { TaskReader } from "@/convex/tasks/view"
import { isTerminalComplete } from "@/convex/tasks/status/rules"
import { TASK_STATUSES } from "@/convex/tasks/status/validators"
import { v, type Infer } from "convex/values"

const COMPETITION_LIMIT = 6
const PROJECT_LIMIT = 6
const STEWARD_OVERDUE_LIMIT = 20

const taskActionReasonValidator = v.union(
  v.literal("blocking"),
  v.literal("overdue"),
  v.literal("review"),
  v.literal("unassigned-owned"),
  v.literal("assigned-todo"),
  v.literal("in-progress"),
  v.literal("assigned-open")
)

const taskPrimaryActionValidator = v.union(
  v.literal("open-task"),
  v.literal("view"),
  v.literal("claim"),
  v.literal("start"),
  v.literal("complete")
)

const taskActionValidator = v.object({
  reason: taskActionReasonValidator,
  reasonLabel: v.string(),
  primaryAction: taskPrimaryActionValidator,
  explanation: v.string(),
  task: v.object({
    _id: v.id("tasks"),
    name: v.string(),
    dueDate: v.nullable(v.string()),
    parent: inlineParent,
    root: taskBoardRoot,
  }),
})

type TaskActionReason = Infer<typeof taskActionReasonValidator>
type TaskPrimaryAction = Infer<typeof taskPrimaryActionValidator>
type TaskActionDetails = Omit<Infer<typeof taskActionValidator>, "task">
type TaskAction = Infer<typeof taskActionValidator>
type OwnerId = CompetitionOrProjectRef["id"]

const workSummary = {
  name: v.string(),
  phase: phaseSnapshotValidator,
  activeTaskCount: v.number(),
  blockedTaskCount: v.number(),
  overdueTaskCount: v.number(),
}

const competitionWorkSummaryValidator = v.object({
  ...workSummary,
  _id: v.id("competitions"),
  compDates: v.object({
    from: v.nullable(v.string()),
    to: v.nullable(v.string()),
  }),
})

const projectWorkSummaryValidator = v.object({
  ...workSummary,
  _id: v.id("projects"),
})

interface WorkCounts {
  activeTaskCount: number
  blockedTaskCount: number
  overdueTaskCount: number
}

function compareWork(
  left: WorkCounts & { name: string },
  right: WorkCounts & { name: string }
) {
  const risk = (work: WorkCounts) =>
    work.blockedTaskCount + work.overdueTaskCount
  return (
    risk(right) - risk(left) ||
    right.activeTaskCount - left.activeTaskCount ||
    left.name.localeCompare(right.name)
  )
}

async function summarizeWork(
  rows: TaskBoardSummary[],
  data: Awaited<ReturnType<typeof loadHomeTaskData>>,
  overdue: ReadonlySet<Id<"tasks">>,
  getOpenBlockers: TaskReader["getOpenBlockers"]
) {
  const { readableCompetitions, readableProjects, boardData } = data
  const phaseById = new Map(boardData.phases.map((phase) => [phase._id, phase]))
  const counts = new Map<OwnerId, WorkCounts>()
  const current = new Map(
    [...readableCompetitions, ...readableProjects].map((root) => [
      root._id,
      root.phaseId,
    ])
  )
  await Promise.all(
    rows.map(async (row) => {
      const id = row.task.root.id
      const phaseId = current.get(id)
      if (phaseId == null) return
      const work = counts.get(id) ?? {
        activeTaskCount: 0,
        blockedTaskCount: 0,
        overdueTaskCount: 0,
      }
      counts.set(id, work)
      if (overdue.has(row.task._id)) work.overdueTaskCount++
      if (
        row.phaseId !== phaseId ||
        row.statusView.effectiveStatus === "backlog"
      )
        return
      work.activeTaskCount++
      const blockers = await getOpenBlockers(row.task._id)
      if (blockers.length > 0) work.blockedTaskCount++
    })
  )

  function summary(root: Doc<"competitions"> | Doc<"projects">) {
    const work = counts.get(root._id)
    if (!work || work.activeTaskCount === 0) return null
    return {
      name: root.name,
      phase: phaseSnapshot(
        root.phaseId !== null ? phaseById.get(root.phaseId) : null
      ),
      ...work,
    }
  }

  return {
    competitionsWithWork: readableCompetitions
      .flatMap((competition) => {
        const work = summary(competition)
        return work
          ? [
              {
                _id: competition._id,
                compDates: competition.compDates,
                ...work,
              },
            ]
          : []
      })
      .sort((left, right) => {
        const a = competitionPrimaryStart(left.compDates) ?? "9999-12-31"
        const b = competitionPrimaryStart(right.compDates) ?? "9999-12-31"
        return a.localeCompare(b) || compareWork(left, right)
      })
      .slice(0, COMPETITION_LIMIT),
    projectsWithWork: readableProjects
      .flatMap((project) => {
        const work = summary(project)
        return work ? [{ _id: project._id, ...work }] : []
      })
      .sort(compareWork)
      .slice(0, PROJECT_LIMIT),
  }
}

function blockedActiveTasksByBlockingTask(
  blockers: Doc<"taskBlockers">[],
  rows: TaskBoardSummary[]
) {
  const active = new Map(
    rows
      .filter((row) => row.statusView.effectiveStatus !== "backlog")
      .map((row) => [row.task._id, row.task.name])
  )
  const blockedTasks = new Map<Id<"tasks">, string[]>()
  for (const { blockedTaskId, blockingTaskId } of blockers) {
    const name = active.get(blockedTaskId)
    if (name === undefined) continue
    const entries = blockedTasks.get(blockingTaskId) ?? []
    entries.push(name)
    blockedTasks.set(blockingTaskId, entries)
  }
  return blockedTasks
}

function primaryActionForBlockingTask(
  row: TaskBoardSummary
): TaskPrimaryAction {
  if (
    row.statusView.effectiveStatus === "to-do" &&
    row.statusView.statusOptions.includes("in-progress")
  ) {
    return "start"
  }

  if (
    row.statusView.effectiveStatus === "in-progress" &&
    row.statusView.statusOptions.includes("done")
  ) {
    return "complete"
  }

  return "open-task"
}

function formatBlockedTaskExplanation(blockedTasks: string[]) {
  if (blockedTasks.length === 1) return `Blocking ${blockedTasks[0]}.`
  const [first, second] = blockedTasks
  if (blockedTasks.length === 2) {
    return `Blocking ${first} and ${second}.`
  }
  return `Blocking ${first}, ${second}, and ${String(
    blockedTasks.length - 2
  )} more.`
}

function overdueExplanation(row: TaskBoardSummary) {
  if (row.task.dueDate !== null) {
    return `This task is overdue. Due ${row.task.dueDate}.`
  }
  return "This task is overdue."
}

function overdueTaskAction(row: TaskBoardSummary): TaskActionDetails {
  return {
    reason: "overdue",
    reasonLabel: "Overdue",
    primaryAction: "open-task",
    explanation: overdueExplanation(row),
  }
}

interface HomeActionContext {
  userId: Id<"users">
  teamNames: ReadonlyMap<Id<"teams">, string>
  pendingReviewTaskIds: ReadonlySet<Id<"tasks">>
  blockedActiveTasks: ReadonlyMap<Id<"tasks">, string[]>
  subscribedTaskIds: ReadonlySet<Id<"tasks">>
  overdue: ReadonlySet<Id<"tasks">>
}

function classifyTaskAction(
  row: TaskBoardSummary,
  context: HomeActionContext
): TaskActionDetails | null {
  const {
    userId,
    teamNames,
    pendingReviewTaskIds,
    blockedActiveTasks,
    subscribedTaskIds,
    overdue,
  } = context
  const { owner, assigneeIds } = row.task
  const assignedToUser = concreteAssigneeIds(assigneeIds).includes(userId)
  const ownerTeam =
    owner?.type === "teams" ? teamNames.get(owner.id) : undefined
  const ownedByUserOrTeam = owner?.id === userId || ownerTeam !== undefined
  const mine = assignedToUser || ownedByUserOrTeam
  const blockedTasks = blockedActiveTasks.get(row.task._id) ?? []

  if (
    pendingReviewTaskIds.has(row.task._id) &&
    row.statusView.effectiveStatus === "awaiting-review"
  ) {
    return {
      reason: "review",
      reasonLabel: "Awaiting your review",
      primaryAction: "view",
      explanation: "Your review is needed before this can move on.",
    }
  }

  if (
    mine &&
    blockedTasks.length > 0 &&
    row.statusView.effectiveStatus !== "backlog"
  ) {
    return {
      reason: "blocking",
      reasonLabel: "Blocking",
      primaryAction: primaryActionForBlockingTask(row),
      explanation: formatBlockedTaskExplanation(blockedTasks),
    }
  }

  if (
    (assignedToUser || subscribedTaskIds.has(row.task._id)) &&
    overdue.has(row.task._id)
  ) {
    return overdueTaskAction(row)
  }

  if (
    ownedByUserOrTeam &&
    assigneeIds === "assignable" &&
    row.statusView.effectiveStatus !== "backlog"
  ) {
    return {
      reason: "unassigned-owned",
      reasonLabel: "Needs assignee",
      primaryAction: "claim",
      explanation:
        ownerTeam === undefined
          ? "You own this, no assignee."
          : `${ownerTeam} owns this, no assignee.`,
    }
  }

  if (assignedToUser && row.statusView.effectiveStatus === "in-progress") {
    const canComplete = row.statusView.statusOptions.includes("done")
    return {
      reason: "in-progress",
      reasonLabel: "In progress",
      primaryAction: canComplete ? "complete" : "open-task",
      explanation: canComplete
        ? "Ready to finish from here."
        : "Continue this task.",
    }
  }

  if (assignedToUser && row.statusView.effectiveStatus === "to-do") {
    return {
      reason: "assigned-todo",
      reasonLabel: "Ready to start",
      primaryAction: "start",
      explanation: "Assigned to you.",
    }
  }

  if (assignedToUser && row.statusView.effectiveStatus !== "backlog") {
    return {
      reason: "assigned-open",
      reasonLabel: "Assigned to you",
      primaryAction: "open-task",
      explanation: "This active task is assigned to you.",
    }
  }

  return null
}

const TASK_ACTION_PRIORITY = {
  review: 0,
  blocking: 1,
  overdue: 2,
  "unassigned-owned": 3,
  "in-progress": 4,
  "assigned-todo": 5,
  "assigned-open": 6,
} satisfies Record<TaskActionReason, number>

function sortTaskActions(actions: TaskAction[]): TaskAction[] {
  return [...actions].sort((left, right) => {
    const reasonRank =
      TASK_ACTION_PRIORITY[left.reason] - TASK_ACTION_PRIORITY[right.reason]
    if (reasonRank !== 0) return reasonRank

    const leftDue = left.task.dueDate ?? "9999-12-31"
    const rightDue = right.task.dueDate ?? "9999-12-31"
    if (leftDue !== rightDue) return leftDue.localeCompare(rightDue)

    return left.task.name.localeCompare(right.task.name)
  })
}

function isActionNeeded(action: TaskAction) {
  return (
    action.reason === "review" ||
    action.reason === "blocking" ||
    action.reason === "overdue" ||
    action.reason === "unassigned-owned"
  )
}

function toHomeAction(
  row: TaskBoardSummary,
  action: TaskActionDetails
): TaskAction {
  return {
    ...action,
    task: {
      _id: row.task._id,
      name: row.task.name,
      dueDate: row.task.dueDate,
      parent: row.parent,
      root: row.root,
    },
  }
}

export const getHome = query({
  args: {
    today: v.string(),
  },
  returns: v.object({
    actionNeeded: v.array(taskActionValidator),
    assignedWork: v.array(taskActionValidator),
    stewardOverdue: v.array(taskActionValidator),
    competitionsWithWork: v.array(competitionWorkSummaryValidator),
    projectsWithWork: v.array(projectWorkSummaryValidator),
  }),
  handler: async (ctx, args) => {
    const { principal, teams } = await requirePrincipalContext(ctx)
    const data = await loadHomeTaskData(ctx, principal)
    const {
      boardData,
      readableCompetitions,
      readableProjects,
      subscribedTaskIds,
      pendingReviewTaskIds,
    } = data
    const reader = createTaskBoardReader(ctx, boardData)
    const openRows = await reader.getSummaries({
      effectiveStatuses: TASK_STATUSES.filter(
        (status) => !isTerminalComplete(status)
      ),
    })
    const { competitions, projects, phases, taskBlockers } = boardData
    const currentPhase = new Map(
      [...competitions, ...projects].map((root) => [root._id, root.phaseId])
    )
    const phaseSortKeyById = buildPhaseSortKeyById(phases)
    const overdue = new Set(
      openRows
        .filter((row) =>
          isTaskOverdue({
            effectiveStatus: row.statusView.effectiveStatus,
            dueDate: row.task.dueDate,
            directPhaseId:
              row.task.parent.type === "phases" ? row.task.parent.id : null,
            ownerCurrentPhaseId: currentPhase.get(row.task.root.id) ?? null,
            phaseSortKeyById,
            today: args.today,
          })
        )
        .map((row) => row.task._id)
    )
    const stewardRoots = new Set<OwnerId>([
      ...readableCompetitions
        .filter((root) => isCompetitionSteward(principal, root))
        .map((root) => root._id),
      ...readableProjects
        .filter((root) => isProjectLead(principal, root))
        .map((root) => root._id),
    ])
    const context: HomeActionContext = {
      userId: principal.userId,
      teamNames: new Map(teams.map((team) => [team._id, team.name])),
      pendingReviewTaskIds,
      blockedActiveTasks: blockedActiveTasksByBlockingTask(
        taskBlockers,
        openRows
      ),
      subscribedTaskIds,
      overdue,
    }
    const actionNeeded: TaskAction[] = []
    const assignedWork: TaskAction[] = []
    const stewardOverdue: TaskAction[] = []
    for (const row of openRows) {
      const details = classifyTaskAction(row, context)
      if (details) {
        const action = toHomeAction(row, details)
        if (isActionNeeded(action)) {
          actionNeeded.push(action)
          continue
        }
        assignedWork.push(action)
      }
      if (overdue.has(row.task._id) && stewardRoots.has(row.task.root.id)) {
        stewardOverdue.push(toHomeAction(row, overdueTaskAction(row)))
      }
    }

    return {
      actionNeeded: sortTaskActions(actionNeeded),
      assignedWork: sortTaskActions(assignedWork),
      stewardOverdue: sortTaskActions(stewardOverdue).slice(
        0,
        STEWARD_OVERDUE_LIMIT
      ),
      ...(await summarizeWork(openRows, data, overdue, reader.getOpenBlockers)),
    }
  },
})
