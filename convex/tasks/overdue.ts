import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { TaskInlineRow } from "@/convex/tasks/inlineRow"
import type { TaskWithStatusView } from "@/convex/tasks/status/resolver"
import {
  isTerminalComplete,
  type TaskStatus,
} from "@/convex/tasks/status/rules"

export interface OverdueContext {
  today: string
  ownerCurrentPhaseId: Id<"phases"> | null
  phaseSortKeyById: Map<Id<"phases">, string>
}

export function buildPhaseSortKeyById(
  phases: Pick<Doc<"phases">, "_id" | "sortKey">[]
) {
  return new Map(phases.map((phase) => [phase._id, phase.sortKey]))
}

export function isTaskOverdue({
  effectiveStatus,
  dueDate,
  directPhaseId,
  ownerCurrentPhaseId,
  phaseSortKeyById,
  today,
}: OverdueContext & {
  effectiveStatus: TaskStatus
  dueDate: string | null
  directPhaseId: Id<"phases"> | null
}) {
  if (isTerminalComplete(effectiveStatus)) return false
  if (dueDate !== null) return dueDate < today
  if (directPhaseId === null || ownerCurrentPhaseId === null) return false
  const phase = phaseSortKeyById.get(directPhaseId)
  const current = phaseSortKeyById.get(ownerCurrentPhaseId)
  return phase !== undefined && current !== undefined && phase < current
}

export function countOverdueInSection(
  rows: TaskInlineRow[],
  flowSteps: TaskWithStatusView[],
  input: OverdueContext & { sectionPhaseId: Id<"phases"> | null }
) {
  const overdueRows = rows.filter(({ task, statusView, parent }) =>
    isTaskOverdue({
      ...input,
      effectiveStatus: statusView.effectiveStatus,
      dueDate: task.dueDate,
      directPhaseId: parent === null ? input.sectionPhaseId : null,
    })
  )
  const overdueSteps = flowSteps.filter(({ task, statusView }) =>
    isTaskOverdue({
      ...input,
      effectiveStatus: statusView.effectiveStatus,
      dueDate: task.dueDate,
      directPhaseId: null,
    })
  )
  return overdueRows.length + overdueSteps.length
}
