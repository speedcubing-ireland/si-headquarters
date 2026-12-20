import type { Id } from "@/convex/_generated/dataModel"
import { describe, expect, it } from "vitest"
import {
  collectFilterEntityIds,
  unresolvedFilterIds,
  filterTaskRowsForListPage,
  filterTaskRows,
  type TaskRowFilterInput,
} from "@/features/tasks/list/task-filters"
import {
  emptyTasksFilters,
  type TasksFilters,
} from "@/features/tasks/list/task-list-types"
import type { TaskBoardRow } from "@/convex/tasks/boardReader"

function filtersWith(overrides: Partial<TasksFilters>): TasksFilters {
  return { ...emptyTasksFilters, ...overrides }
}

function row(
  status: TaskBoardRow["statusView"]["effectiveStatus"],
  kind: TaskBoardRow["task"]["kind"],
  dueDate: string | null,
  owner: TaskRowFilterInput["owner"] = null,
  pendingReviewerTeams: TaskRowFilterInput["pendingReviewerTeams"] = []
): TaskRowFilterInput {
  return {
    statusView: { effectiveStatus: status },
    task: { kind, dueDate },
    assignees: {
      mode: "none",
      userIds: [],
      users: [],
    },
    owner,
    labels: [],
    root: {
      type: "projects",
      id: "project" as Id<"projects">,
      name: "Project",
    },
    phaseId: "phase" as Id<"phases">,
    dependencyStatuses: [],
    pendingReviewerTeams,
  }
}

const rows = [
  row("to-do", "standard", "2026-06-10"),
  row("done", "flow", "2026-07-01"),
  row("to-do", "flow", "2026-06-20"),
]

describe("filterTaskRows match mode", () => {
  const baseFilters = {
    ...emptyTasksFilters,
    status: [{ values: ["to-do"], isNot: false }],
    kind: [{ values: ["flow"], isNot: false }],
  }

  it("match all requires every filter type", () => {
    expect(filterTaskRows(rows, baseFilters, "all")).toHaveLength(1)
  })

  it("match any matches if any filter type matches", () => {
    expect(filterTaskRows(rows, baseFilters, "any")).toHaveLength(3)
  })
})

describe("pendingTeamApproval filter", () => {
  const teamA = { _id: "teamA" as Id<"teams">, name: "Events" }
  const teamB = { _id: "teamB" as Id<"teams">, name: "Tech" }

  const rowWithTeams = (teams: (typeof teamA)[]) =>
    row("to-do", "standard", null, null, teams)

  const pendingRows = [
    rowWithTeams([teamA]),
    rowWithTeams([teamB]),
    rowWithTeams([teamA, teamB]),
    rowWithTeams([]),
  ]

  it("matches rows where the selected team has an outstanding approval", () => {
    const filters = {
      ...emptyTasksFilters,
      pendingTeamApproval: [{ values: ["teamA"], isNot: false }],
    }
    expect(filterTaskRows(pendingRows, filters, "all")).toEqual([
      pendingRows[0],
      pendingRows[2],
    ])
  })

  it("supports isNot to exclude rows where the team has an outstanding approval", () => {
    const filters = {
      ...emptyTasksFilters,
      pendingTeamApproval: [{ values: ["teamA"], isNot: true }],
    }
    expect(filterTaskRows(pendingRows, filters, "all")).toEqual([
      pendingRows[1],
      pendingRows[3],
    ])
  })

  it("returns no rows when no task has a pending approval for any of the selected teams", () => {
    const filters = {
      ...emptyTasksFilters,
      pendingTeamApproval: [{ values: ["teamC"], isNot: false }],
    }
    expect(filterTaskRows(pendingRows, filters, "all")).toHaveLength(0)
  })
})

describe("filterTaskRowsForListPage", () => {
  it("applies overlay filters as a separate layer on top of hidden view filters", () => {
    const viewFilters = {
      ...emptyTasksFilters,
      status: [{ values: ["to-do"], isNot: false }],
      kind: [{ values: ["flow"], isNot: false }],
    }
    const overlayFilters = {
      ...emptyTasksFilters,
      status: [{ values: ["done"], isNot: false }],
    }

    expect(
      filterTaskRowsForListPage({
        rows,
        viewFilters,
        viewMatchMode: "any",
        overlayFilters,
        overlayMatchMode: "all",
      })
    ).toEqual([rows[1]])
  })

  it("does not let an empty overlay match mode change hidden view filtering", () => {
    const viewFilters = {
      ...emptyTasksFilters,
      status: [{ values: ["to-do"], isNot: false }],
      kind: [{ values: ["flow"], isNot: false }],
    }

    expect(
      filterTaskRowsForListPage({
        rows,
        viewFilters,
        viewMatchMode: "any",
        overlayFilters: emptyTasksFilters,
        overlayMatchMode: "all",
      })
    ).toEqual(rows)
  })
})

describe("collectFilterEntityIds", () => {
  it("returns empty arrays when there is nothing to resolve", () => {
    expect(collectFilterEntityIds([emptyTasksFilters])).toEqual({
      userIds: [],
      teamIds: [],
      labelIds: [],
      competitionIds: [],
      phaseIds: [],
    })
  })

  it("collects entity ids by key and ignores enum/static keys", () => {
    const filters = filtersWith({
      status: [{ values: ["to-do"], isNot: false }],
      dependency: [{ values: ["blocking"], isNot: false }],
      assignee: [{ values: ["user-1", "unassigned"], isNot: false }],
      owner: [{ values: ["users:user-2", "teams:team-1"], isNot: false }],
      labels: [{ values: ["label-1"], isNot: false }],
      competition: [{ values: ["comp-1"], isNot: false }],
      phase: [{ values: ["phase-1"], isNot: false }],
      pendingTeamApproval: [{ values: ["team-2"], isNot: false }],
    })

    expect(collectFilterEntityIds([filters])).toEqual({
      userIds: ["user-1", "user-2"],
      teamIds: ["team-1", "team-2"],
      labelIds: ["label-1"],
      competitionIds: ["comp-1"],
      phaseIds: ["phase-1"],
    })
  })

  it("dedupes ids across multiple filter sets", () => {
    const locked = filtersWith({
      assignee: [{ values: ["user-1"], isNot: false }],
    })
    const edit = filtersWith({
      assignee: [{ values: ["user-1", "user-3"], isNot: false }],
      owner: [{ values: ["teams:team-1"], isNot: false }],
    })

    expect(collectFilterEntityIds([locked, edit])).toEqual({
      userIds: ["user-1", "user-3"],
      teamIds: ["team-1"],
      labelIds: [],
      competitionIds: [],
      phaseIds: [],
    })
  })
})

it("skips known filter choices and only requests missing entities", () => {
  const id = "team" as Id<"teams">
  const phase = "phase" as Id<"phases">
  const lookup = {
    users: [],
    teams: [],
    pendingTeamApprovals: [{ _id: id, name: "Team" }],
    competitions: [],
    phases: [{ _id: phase, name: "Phase" }],
    labels: [],
  }
  const ids = {
    userIds: [],
    teamIds: [id],
    labelIds: [],
    phaseIds: [phase],
    competitionIds: [],
  }
  expect(unresolvedFilterIds(ids, lookup)).toBe("skip")
  expect(
    unresolvedFilterIds({ ...ids, phaseIds: [phase, "other"] }, lookup)
  ).toEqual({ ...ids, teamIds: [], phaseIds: ["other"] })
})
