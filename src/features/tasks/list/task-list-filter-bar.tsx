import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { DisplayMenu } from "@/features/list-views/components/display-menu"
import type { DisplayColumnOption } from "@/features/list-views/components/display-menu"
import { TaskMatchModeToggle } from "@/features/tasks/list/task-match-mode-toggle"
import { useTaskListPage } from "@/features/tasks/list/task-list-context"
import { useMemo } from "react"
import { TasksFilterPopover, TasksFilterChips } from "./task-filter-ui"
import { useTaskFilters } from "./task-filters"
import type { TaskBoardRow } from "@/convex/tasks/boardReader"

export function TaskListFilterBar({
  rows,
  columnOptions,
}: {
  rows: TaskBoardRow[] | undefined
  columnOptions: DisplayColumnOption[]
}) {
  const {
    lockedFilters,
    editFilters,
    display,
    setDisplay,
    isDirty,
    activeViewId,
    savedViews,
    createViewPublic,
    setCreateViewPublic,
    createViewOpen,
    hasVisibleFilterChips,
    canClearFilters,
    clearEditableFilters,
  } = useTaskListPage()

  const filters = useMemo(
    () => (lockedFilters ? [lockedFilters, editFilters] : [editFilters]),
    [lockedFilters, editFilters]
  )
  const { filterTypes, optionsByKey, chipDefs } = useTaskFilters(rows, filters)
  return (
    <>
      <div className="flex shrink-0 items-center gap-2">
        <TasksFilterPopover filterTypes={filterTypes} />
      </div>
      {hasVisibleFilterChips ? (
        <div className="order-3 flex min-w-0 basis-full flex-wrap items-center gap-2 @sm/main:order-none @sm/main:flex-1 @sm/main:basis-auto">
          <TasksFilterChips optionsByKey={optionsByKey} chipDefs={chipDefs} />
          <TaskMatchModeToggle />
        </div>
      ) : null}
      <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2">
        {createViewOpen ? (
          <div className="flex items-center gap-2">
            <Checkbox
              id="create-view-public"
              checked={createViewPublic}
              onCheckedChange={(checked) => {
                setCreateViewPublic(checked === true)
              }}
            />
            <Label htmlFor="create-view-public" className="text-sm">
              Public view
            </Label>
          </div>
        ) : null}
        {canClearFilters ? (
          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={clearEditableFilters}
          >
            Clear
          </Button>
        ) : null}
        <DisplayMenu
          display={display}
          columnOptions={columnOptions}
          onChange={setDisplay}
        />
        {isDirty && activeViewId !== null ? (
          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={() => {
              void savedViews.saveActiveView()
            }}
          >
            Save view
          </Button>
        ) : null}
      </div>
    </>
  )
}
