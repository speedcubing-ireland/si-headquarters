import { expect, test } from "vitest"
import type { Id } from "@/convex/_generated/dataModel"
import { buildPhaseSortKeyById, isTaskOverdue } from "@/convex/tasks/overdue"
import type { TaskStatus } from "@/convex/tasks/status/rules"

const earlier = "phase-a" as Id<"phases">
const current = "phase-b" as Id<"phases">
const today = "2026-06-09"
const phaseSortKeyById = buildPhaseSortKeyById([
  { _id: earlier, sortKey: "a" },
  { _id: current, sortKey: "b" },
])

test.each<[TaskStatus, string | null, Id<"phases"> | null, boolean]>([
  ["done", "2000-01-01", earlier, false],
  ["cancelled", null, earlier, false],
  ["to-do", "2000-01-01", current, true],
  ["backlog", "2000-01-01", null, true],
  ["to-do", today, earlier, false],
  ["to-do", "2999-01-01", earlier, false],
  ["to-do", null, earlier, true],
  ["to-do", null, current, false],
  ["to-do", null, null, false],
])(
  "overdue for %s due %s with direct phase %s is %s",
  (effectiveStatus, dueDate, directPhaseId, expected) => {
    expect(
      isTaskOverdue({
        effectiveStatus,
        dueDate,
        directPhaseId,
        today,
        ownerCurrentPhaseId: current,
        phaseSortKeyById,
      })
    ).toBe(expected)
  }
)
