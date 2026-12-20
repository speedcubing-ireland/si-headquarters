import {
  TASK_STATUS_META,
  TASK_STATUS_ORDER,
  TaskStatusIcon,
} from "@/features/tasks/status"
import { LabelBadge } from "@/components/data-selectors/task-label-badge"
import { ObjectAvatar } from "@/components/object-avatar"
import type { FilterOption } from "@/features/list-views/components/filter-option-row"
import type { ArrayFilterChipDef } from "@/features/list-views/components/array-filter-chips"
import {
  matchesFilterItems,
  matchesPointInDateRange,
} from "@/features/list-views/filter-engine"
import { hasDateRangeValue } from "@/features/list-views/types"
import type { MatchMode } from "@/features/list-views/types"
import {
  TASK_FILTER_ARRAY_KEYS,
  type TaskFilterKey,
  type TasksFilters,
} from "@/features/tasks/list/task-list-types"
import type { TaskBoardRow } from "@/convex/tasks/boardReader"
import { isTaskStatus } from "@/convex/tasks/status/validators"
import { api } from "@/convex/_generated/api"
import type { FunctionArgs, FunctionReturnType } from "convex/server"
import type { PublicUser } from "@/convex/users/validators"
import { useCurrentSession } from "@/features/auth/ability"
import { useQuery } from "convex/react"
import {
  BanIcon,
  CassetteTapeIcon,
  CircleDotIcon,
  ClipboardCheckIcon,
  TagIcon,
  TargetIcon,
  TrophyIcon,
  UserIcon,
  type LucideIcon,
} from "lucide-react"
import { useMemo, type ReactNode } from "react"

export type TaskRowFilterInput = Pick<
  TaskBoardRow,
  | "assignees"
  | "owner"
  | "labels"
  | "dependencyStatuses"
  | "pendingReviewerTeams"
  | "root"
  | "phaseId"
> & {
  statusView: Pick<TaskBoardRow["statusView"], "effectiveStatus">
  task: Pick<TaskBoardRow["task"], "kind" | "dueDate">
}

interface TaskFilterFieldConfig {
  id: TaskFilterKey
  label: string
  icon: LucideIcon
  getRowValues: (row: TaskRowFilterInput) => string[]
}

export const TASK_FILTER_FIELDS: TaskFilterFieldConfig[] = [
  {
    id: "status",
    label: "Status",
    icon: CircleDotIcon,
    getRowValues: (row) => [row.statusView.effectiveStatus],
  },
  {
    id: "kind",
    label: "Kind",
    icon: CassetteTapeIcon,
    getRowValues: (row) => [row.task.kind],
  },
  {
    id: "assignee",
    label: "Assignee",
    icon: UserIcon,
    getRowValues: (row) =>
      row.assignees.mode === "assigned"
        ? row.assignees.userIds
        : ["unassigned"],
  },
  {
    id: "owner",
    label: "Owner",
    icon: TargetIcon,
    getRowValues: (row) => {
      if (row.owner === null) return ["unassigned"]
      return [`${row.owner.type}:${row.owner._id}`]
    },
  },
  {
    id: "labels",
    label: "Labels",
    icon: TagIcon,
    getRowValues: (row) => row.labels.map((label) => label._id),
  },
  {
    id: "competition",
    label: "Competition",
    icon: TrophyIcon,
    getRowValues: (row) =>
      row.root.type === "competitions" ? [row.root.id] : [],
  },
  {
    id: "phase",
    label: "Phase",
    icon: CircleDotIcon,
    getRowValues: (row) => [row.phaseId],
  },
  {
    id: "dependency",
    label: "Dependencies",
    icon: BanIcon,
    getRowValues: (row) => row.dependencyStatuses,
  },
  {
    id: "pendingTeamApproval",
    label: "Pending team approvals",
    icon: ClipboardCheckIcon,
    getRowValues: (row) => row.pendingReviewerTeams.map((t) => t._id),
  },
]

const STATUS_OPTIONS: FilterOption[] = TASK_STATUS_ORDER.map((status) => ({
  value: status,
  label: TASK_STATUS_META[status].label,
  taskStatus: status,
}))

const KIND_OPTIONS: FilterOption[] = [
  { value: "standard", label: "Standard", icon: CircleDotIcon },
  { value: "flow", label: "Flow", icon: CassetteTapeIcon },
]

const DEPENDENCY_OPTIONS: FilterOption[] = [
  { value: "blocking", label: "Blocking", icon: BanIcon },
  { value: "blocked", label: "Blocked", icon: BanIcon },
  { value: "no-dependencies", label: "No dependencies", icon: CircleDotIcon },
]

function userToFilterOption(user: PublicUser): FilterOption {
  return {
    value: user._id,
    label: user.name ?? "Unknown",
    avatar: { name: user.name ?? "?", image: user.image ?? null },
  }
}

function sortByName(left: { name: string }, right: { name: string }) {
  return left.name.localeCompare(right.name)
}

function uniqueLookupValues(
  rows: TaskBoardRow[] | undefined
): TaskFilterLookup {
  const users = new Map<string, PublicUser>()
  const teams = new Map<string, TaskFilterLookup["teams"][number]>()
  const labels = new Map<string, TaskFilterLookup["labels"][number]>()
  const competitions = new Map<
    string,
    TaskFilterLookup["competitions"][number]
  >()
  const phases = new Map<string, TaskFilterLookup["phases"][number]>()
  const pendingTeamApprovals = new Map<
    string,
    TaskFilterLookup["teams"][number]
  >()

  for (const row of rows ?? []) {
    for (const user of row.assignees.users) {
      users.set(user._id, user)
    }
    if (row.owner?.type === "users") {
      users.set(row.owner._id, row.owner)
    }
    if (row.owner?.type === "teams") {
      teams.set(row.owner._id, row.owner)
    }
    for (const label of row.labels) {
      labels.set(label._id, label)
    }
    if (row.root.type === "competitions") {
      competitions.set(row.root.id, { _id: row.root.id, name: row.root.name })
    }
    phases.set(row.phaseId, { _id: row.phaseId, name: row.phaseName })
    for (const team of row.pendingReviewerTeams) {
      pendingTeamApprovals.set(team._id, team)
    }
  }

  return {
    users: [...users.values()].sort((left, right) =>
      (left.name ?? "").localeCompare(right.name ?? "")
    ),
    teams: [...teams.values()].sort(sortByName),
    labels: [...labels.values()].sort(sortByName),
    competitions: [...competitions.values()].sort(sortByName),
    phases: [...phases.values()].sort(sortByName),
    pendingTeamApprovals: [...pendingTeamApprovals.values()].sort(sortByName),
  }
}

export function filterTaskRows<TRow extends TaskRowFilterInput>(
  rows: TRow[],
  filters: TasksFilters,
  matchMode: MatchMode
): TRow[] {
  const activeFields = TASK_FILTER_FIELDS.filter(
    (field) => filters[field.id].length > 0
  )
  const hasDueDate = hasDateRangeValue(filters.dueDate)

  if (activeFields.length === 0 && !hasDueDate) {
    return rows
  }

  return rows.filter((row) => {
    const matchers: boolean[] = activeFields.map((field) =>
      matchesFilterItems(filters[field.id], field.getRowValues(row), matchMode)
    )

    if (hasDueDate && filters.dueDate) {
      matchers.push(matchesPointInDateRange(row.task.dueDate, filters.dueDate))
    }

    return matchMode === "all"
      ? matchers.every(Boolean)
      : matchers.some(Boolean)
  })
}

export function filterTaskRowsForListPage<TRow extends TaskRowFilterInput>({
  rows,
  viewFilters,
  viewMatchMode,
  overlayFilters,
  overlayMatchMode,
}: {
  rows: TRow[]
  viewFilters: TasksFilters
  viewMatchMode: MatchMode
  overlayFilters: TasksFilters
  overlayMatchMode: MatchMode
}): TRow[] {
  const viewRows = filterTaskRows(rows, viewFilters, viewMatchMode)
  return filterTaskRows(viewRows, overlayFilters, overlayMatchMode)
}

type ResolvedFilterEntities = FunctionReturnType<
  typeof api.tasks.filterChips.resolveEntities
>
export type TaskFilterLookup = ResolvedFilterEntities & {
  pendingTeamApprovals: ResolvedFilterEntities["teams"]
}
export type FilterChipEntityIds = FunctionArgs<
  typeof api.tasks.filterChips.resolveEntities
>

export function collectFilterEntityIds(
  filterSets: TasksFilters[]
): FilterChipEntityIds {
  const userIds = new Set<string>()
  const teamIds = new Set<string>()
  const labelIds = new Set<string>()
  const competitionIds = new Set<string>()
  const phaseIds = new Set<string>()

  for (const filters of filterSets) {
    for (const key of TASK_FILTER_ARRAY_KEYS) {
      for (const item of filters[key]) {
        for (const value of item.values) {
          if (value === "unassigned") continue
          switch (key) {
            case "assignee":
              userIds.add(value)
              break
            case "owner": {
              const [type, id] = value.split(":")
              if (type === "users") userIds.add(id)
              else if (type === "teams") teamIds.add(id)
              break
            }
            case "labels":
              labelIds.add(value)
              break
            case "competition":
              competitionIds.add(value)
              break
            case "phase":
              phaseIds.add(value)
              break
            case "pendingTeamApproval":
              teamIds.add(value)
              break
            case "status":
            case "kind":
            case "dependency":
              break
          }
        }
      }
    }
  }

  return {
    userIds: [...userIds],
    teamIds: [...teamIds],
    labelIds: [...labelIds],
    competitionIds: [...competitionIds],
    phaseIds: [...phaseIds],
  }
}

function mergeById<T extends { _id: string }>(base: T[], extra: T[]): T[] {
  const seen = new Set(base.map((entry) => entry._id))
  const merged = [...base]
  for (const entry of extra) {
    if (!seen.has(entry._id)) {
      seen.add(entry._id)
      merged.push(entry)
    }
  }
  return merged
}

function mergeLookupWithResolved(
  lookup: TaskFilterLookup,
  resolved: ResolvedFilterEntities | undefined
): TaskFilterLookup {
  if (resolved === undefined) return lookup
  return {
    users: mergeById(lookup.users, resolved.users),
    teams: mergeById(lookup.teams, resolved.teams),
    labels: mergeById(lookup.labels, resolved.labels),
    competitions: mergeById(lookup.competitions, resolved.competitions),
    phases: mergeById(lookup.phases, resolved.phases),
    pendingTeamApprovals: mergeById(
      lookup.pendingTeamApprovals,
      resolved.teams
    ),
  }
}

function renderTaskFilterValue(
  key: TaskFilterKey,
  value: string,
  lookup: TaskFilterLookup
): ReactNode {
  switch (key) {
    case "status": {
      if (!isTaskStatus(value)) return value
      return (
        <span className="flex items-center gap-1 text-xs">
          <TaskStatusIcon status={value} size="sm" />
          {TASK_STATUS_META[value].label}
        </span>
      )
    }
    case "kind":
      return <span className="text-xs font-medium capitalize">{value}</span>
    case "assignee": {
      if (value === "unassigned") return "Unassigned"
      const user = lookup.users.find((entry) => entry._id === value)
      if (!user) return value
      return (
        <span className="flex items-center gap-1">
          <ObjectAvatar obj={user} size="sm" />
          <span className="text-xs">{user.name}</span>
        </span>
      )
    }
    case "owner": {
      if (value === "unassigned") return "Unassigned"
      const [type, id] = value.split(":")
      if (type === "users") {
        return lookup.users.find((entry) => entry._id === id)?.name ?? value
      }
      return (
        lookup.teams.find((entry) => entry._id === id)?.name ??
        lookup.pendingTeamApprovals.find((entry) => entry._id === id)?.name ??
        value
      )
    }
    case "labels": {
      const label = lookup.labels.find((entry) => entry._id === value)
      return label ? <LabelBadge label={label} /> : value
    }
    case "competition":
      return (
        lookup.competitions.find((entry) => entry._id === value)?.name ?? value
      )
    case "phase":
      return lookup.phases.find((entry) => entry._id === value)?.name ?? value
    case "dependency":
      return (
        DEPENDENCY_OPTIONS.find((option) => option.value === value)?.label ??
        value
      )
    case "pendingTeamApproval":
      return (
        lookup.pendingTeamApprovals.find((team) => team._id === value)?.name ??
        lookup.teams.find((team) => team._id === value)?.name ??
        value
      )
    default:
      return value
  }
}

export function unresolvedFilterIds(
  ids: FilterChipEntityIds,
  lookup: TaskFilterLookup
) {
  function missing(values: string[], known: { _id: string }[]) {
    if (!values.length) return []
    const keys = new Set(known.map((item) => item._id))
    return values.filter((id) => !keys.has(id))
  }
  const remaining = {
    userIds: missing(ids.userIds, lookup.users),
    teamIds: missing(ids.teamIds, [
      ...lookup.teams,
      ...lookup.pendingTeamApprovals,
    ]),
    labelIds: missing(ids.labelIds, lookup.labels),
    competitionIds: missing(ids.competitionIds, lookup.competitions),
    phaseIds: missing(ids.phaseIds, lookup.phases),
  }
  return Object.values(remaining).some((values) => values.length)
    ? remaining
    : "skip"
}

export function useTaskFilters(
  rows: TaskBoardRow[] | undefined,
  filters: TasksFilters[]
) {
  const viewer = useCurrentSession()?.user
  const filterIds = useMemo(() => collectFilterEntityIds(filters), [filters])
  const rowLookup = useMemo(() => uniqueLookupValues(rows), [rows])
  const known = useMemo(() => {
    if (!viewer || !filterIds.userIds.includes(viewer._id)) return rowLookup
    return { ...rowLookup, users: mergeById(rowLookup.users, [viewer]) }
  }, [rowLookup, viewer, filterIds])
  const queryArgs = useMemo(
    () => (rows === undefined ? "skip" : unresolvedFilterIds(filterIds, known)),
    [rows, filterIds, known]
  )
  const resolved = useQuery(api.tasks.filterChips.resolveEntities, queryArgs)
  const lookup = useMemo(
    () => mergeLookupWithResolved(known, resolved),
    [known, resolved]
  )

  const assigneeOptions = useMemo<FilterOption[]>(
    () => [
      { value: "unassigned", label: "Unassigned", icon: UserIcon },
      ...lookup.users.map(userToFilterOption),
    ],
    [lookup.users]
  )

  const ownerOptions = useMemo<FilterOption[]>(() => {
    const userOptions = lookup.users.map(userToFilterOption).map((option) => ({
      ...option,
      value: `users:${option.value}`,
    }))
    const teamOptions: FilterOption[] = lookup.teams.map((team) => ({
      value: `teams:${team._id}`,
      label: team.name,
      icon: TargetIcon,
    }))
    return [
      { value: "unassigned", label: "Unassigned", icon: UserIcon },
      ...userOptions,
      ...teamOptions,
    ]
  }, [lookup.teams, lookup.users])

  const optionsByKey = useMemo<Record<TaskFilterKey, FilterOption[]>>(
    () => ({
      status: STATUS_OPTIONS,
      kind: KIND_OPTIONS,
      assignee: assigneeOptions,
      owner: ownerOptions,
      labels: lookup.labels.map((label) => ({
        value: label._id,
        label: label.name,
      })),
      competition: lookup.competitions.map((competition) => ({
        value: competition._id,
        label: competition.name,
        icon: TrophyIcon,
      })),
      phase: lookup.phases.map((phase) => ({
        value: phase._id,
        label: phase.name,
      })),
      dependency: DEPENDENCY_OPTIONS,
      pendingTeamApproval: lookup.pendingTeamApprovals.map((team) => ({
        value: team._id,
        label: team.name,
        icon: ClipboardCheckIcon,
      })),
    }),
    [
      assigneeOptions,
      lookup.competitions,
      lookup.labels,
      lookup.pendingTeamApprovals,
      lookup.phases,
      ownerOptions,
    ]
  )

  const filterTypes = useMemo(
    () =>
      TASK_FILTER_FIELDS.map((field) => ({
        id: field.id,
        label: field.label,
        icon: field.icon,
        options: optionsByKey[field.id],
      })),
    [optionsByKey]
  )

  const chipDefs = useMemo<ArrayFilterChipDef<TaskFilterKey>[]>(
    () =>
      TASK_FILTER_FIELDS.map((field) => ({
        key: field.id,
        label: field.label,
        icon: field.icon,
        renderValue: (value: string) =>
          renderTaskFilterValue(field.id, value, lookup),
      })),
    [lookup]
  )

  return { filterTypes, optionsByKey, chipDefs }
}
