import { useTaskFields } from "@/features/tasks/use-task-fields"
import { isTerminalComplete } from "@/convex/tasks/status/rules"
import * as TaskAssigneeSelector from "@/components/data-selectors/task-assignee-selector"
import * as TaskDateSelector from "@/components/data-selectors/task-date-selector"
import * as TaskLabelSelector from "@/components/data-selectors/task-label-selector"
import * as TaskOwnerSelector from "@/components/data-selectors/task-owner-selector"
import * as TaskStatusSelector from "@/components/data-selectors/task-status-selector"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemFooter,
  ItemHeader,
  ItemTitle,
} from "@/components/ui/item"
import { api } from "@/convex/_generated/api"
import type { TaskFlowView } from "@/convex/tasks/flowView"
import { cn } from "@/lib/utils"
import { Link } from "@tanstack/react-router"
import { useMutation } from "convex/react"
import {
  ArrowRightIcon,
  CassetteTapeIcon,
  CornerRightDownIcon,
  ListOrderedIcon,
  Undo2Icon,
} from "lucide-react"
import { memo } from "react"
import "./flow-view.css"
import { taskInlineIndicatorPropsFromRow } from "./task-inline-indicator-props"
import { TaskInlineIndicators } from "./task-inline-indicators"

const itemAppearance = {
  past: {
    railClassName: "bg-foreground",
    markerClassName: "bg-foreground",
  },
  current: {
    railClassName: "bg-muted",
    markerClassName: "border-2 border-foreground",
  },
  future: {
    railClassName: "bg-muted",
    markerClassName: "border-2 border-muted bg-card",
  },
}

type FlowParent = TaskFlowView["parent"]
type FlowStep = TaskFlowView["steps"][number]

const FlowItem = memo(function FlowItem({
  index,
  parent,
  step,
}: {
  index: number
  parent: FlowParent
  step: FlowStep
}) {
  const fields = useTaskFields(step)
  const reopenTask = useMutation(api.tasks.mutations.reopenTask)

  const completed = isTerminalComplete(step.statusView.effectiveStatus)
  const current = parent.currentStepIndex === index
  const past =
    completed &&
    (parent.currentStepIndex === null || parent.currentStepIndex > index)
  const tone = itemAppearance[current ? "current" : past ? "past" : "future"]
  const itemVariant = completed ? "muted" : "outline"
  const taskId = step.task._id

  return (
    <div className="group/flow-step grid grid-cols-[1.75rem_minmax(0,1fr)] gap-2">
      <div aria-hidden="true" className="flex flex-col items-center">
        <div className="relative size-5 shrink-0 rounded-full bg-card">
          {current && (
            <>
              <span className="animate-flow-current-fill absolute inset-1 rounded-full bg-foreground" />
              <span className="animate-flow-current-release absolute inset-0 rounded-full border-2 border-foreground" />
            </>
          )}
          <span
            className={cn(
              "absolute inset-0 z-10 rounded-full",
              tone.markerClassName
            )}
          />
        </div>
        {completed && (
          <div
            className={cn(
              "min-h-4 w-0.5 flex-1 group-last/flow-step:hidden",
              tone.railClassName
            )}
          />
        )}
      </div>
      <div className="min-w-0 pb-4 text-foreground group-last/flow-step:pb-0">
        <Item variant={itemVariant}>
          <ItemHeader>
            <ItemContent>
              <ItemTitle>
                <h3>
                  <span className="font-mono text-muted-foreground">
                    #{index + 1}
                  </span>{" "}
                  <Link
                    to="/tasks/$id"
                    params={{ id: taskId }}
                    title={step.task.name}
                    onClick={(event) => {
                      event.stopPropagation()
                    }}
                    className="font-medium text-foreground hover:text-foreground hover:underline"
                  >
                    {step.task.name}
                  </Link>
                </h3>
                <TaskInlineIndicators
                  {...taskInlineIndicatorPropsFromRow(step)}
                />
              </ItemTitle>
            </ItemContent>
            <ItemActions>
              <TaskStatusSelector.CompactButton
                {...fields.status}
                className="hidden @sm/main:flex"
              />
              {step.canReopen && (
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  onClick={() => {
                    void reopenTask({ id: taskId })
                  }}
                >
                  <Undo2Icon />
                  Reopen
                </Button>
              )}
            </ItemActions>
          </ItemHeader>

          <ItemFooter>
            <ItemActions>
              <TaskLabelSelector.CompactButton {...fields.labels} />
              <TaskDateSelector.CompactButton {...fields.dueDate} />
            </ItemActions>
            <ItemActions>
              <TaskOwnerSelector.NameButton {...fields.owner} />
              <ArrowRightIcon className="hidden size-3.5 shrink-0 text-muted-foreground/70 @sm/main:block" />
              <CornerRightDownIcon className="size-3.5 shrink-0 text-muted-foreground/70 @sm/main:hidden" />
              <span className="hidden @sm/main:inline-flex">
                <TaskAssigneeSelector.CompactButton {...fields.assignees} />
              </span>
            </ItemActions>
          </ItemFooter>
          <ItemFooter className="border-t pt-2 @sm/main:hidden">
            <ItemActions>
              <TaskStatusSelector.CompactButton {...fields.status} />
            </ItemActions>
            <ItemActions>
              <TaskAssigneeSelector.CompactButton {...fields.assignees} />
            </ItemActions>
          </ItemFooter>
        </Item>
      </div>
    </div>
  )
})

export function FlowView({ flow }: { flow: TaskFlowView }) {
  const taskId = flow.parent.taskId
  const setTaskKind = useMutation(api.tasks.mutations.setTaskKind)

  return (
    <div className="col-span-full flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="outline" size="lg" type="button">
              <ListOrderedIcon />
              Edit Tasks
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Convert before editing</DialogTitle>
              <DialogDescription>
                Flow steps cannot be reordered or deleted while flow mode is
                active. Convert this flow to standard subtasks first, then edit
                the task list.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter showCloseButton>
              <Button
                type="button"
                onClick={() => {
                  void setTaskKind({ id: taskId, kind: "standard" })
                }}
              >
                <Undo2Icon />
                To Subtasks
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      <Card className="col-span-full">
        <CardHeader>
          <CardTitle className="flex items-center justify-between gap-2">
            Task Flow
            <CassetteTapeIcon className="size-4" />
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex w-full flex-col">
            {flow.steps.map((step, index) => (
              <FlowItem
                key={step.task._id}
                index={index}
                parent={flow.parent}
                step={step}
              />
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
