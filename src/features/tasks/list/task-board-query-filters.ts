import type { Id } from "@/convex/_generated/dataModel"
import { TASK_STATUSES } from "@/convex/tasks/status/validators"
import { matchesFilterItems } from "@/features/list-views/filter-engine"
import type { FilterItem, MatchMode } from "@/features/list-views/types"
import type { TasksFilters } from "@/features/tasks/list/task-list-types"

function requiredId(items: FilterItem[]) {
  return items.find((item) => !item.isNot && item.values.length === 1)
    ?.values[0]
}

export function taskBoardQueryFilters(
  filters: TasksFilters,
  matchMode: MatchMode,
  userId: Id<"users"> | null
) {
  if (matchMode !== "all") return {}
  const competitionId = requiredId(filters.competition)
  const phaseId = requiredId(filters.phase)
  const assignedToMe =
    userId !== null &&
    filters.assignee.some(
      (item) =>
        !item.isNot && item.values.length === 1 && item.values[0] === userId
    )
  return {
    ...(competitionId !== undefined ? { competitionId } : {}),
    ...(phaseId !== undefined ? { phaseId } : {}),
    ...(assignedToMe ? { assignedToMe: true } : {}),
    ...(filters.status.length > 0
      ? {
          effectiveStatuses: TASK_STATUSES.filter((status) =>
            matchesFilterItems(filters.status, [status], "all")
          ),
        }
      : {}),
  }
}
