import { useTaskFields } from "@/features/tasks/use-task-fields"
import type { TaskPageData } from "@/features/shared/page-data"
import * as TaskDateSelector from "@/components/data-selectors/task-date-selector"
import * as TaskAssigneeSelector from "@/components/data-selectors/task-assignee-selector"
import * as TaskLabelSelector from "@/components/data-selectors/task-label-selector"
import * as TaskOwnerSelector from "@/components/data-selectors/task-owner-selector"
import * as TaskStatusSelector from "@/components/data-selectors/task-status-selector"
import { AddTaskIntegrationButton } from "@/features/tasks/components/add-task-integration-button"
import { AddTaskReviewerButton } from "@/features/tasks/components/add-task-reviewer-button"
import {
  PageCard,
  PageCardContent,
  PageCardFooter,
  PageCardRow,
} from "@/components/page-card"
import {
  CastleIcon,
  InfoIcon,
  TagIcon,
  TargetIcon,
  TrafficConeIcon,
  UserIcon,
} from "lucide-react"

export function TaskPropertiesCard({
  properties,
}: {
  properties: TaskPageData
}) {
  const fields = useTaskFields(properties)
  const taskId = properties.task._id

  return (
    <PageCard title="Properties" icon={<InfoIcon className="size-4" />}>
      <PageCardContent className="flex-1">
        <PageCardRow
          icon={<TrafficConeIcon className="size-4" />}
          label="Status"
        >
          <TaskStatusSelector.PropertyButton {...fields.status} />
        </PageCardRow>
        <PageCardRow icon={<UserIcon className="size-4" />} label="Assignee">
          <TaskAssigneeSelector.PropertyButton {...fields.assignees} />
        </PageCardRow>
        <PageCardRow icon={<CastleIcon className="size-4" />} label="Owner">
          <TaskOwnerSelector.PropertyButton {...fields.owner} />
        </PageCardRow>
        <PageCardRow icon={<TagIcon className="size-4" />} label="Labels">
          <TaskLabelSelector.PropertyButton {...fields.labels} />
        </PageCardRow>
        <PageCardRow icon={<TargetIcon className="size-4" />} label="Due Date">
          <TaskDateSelector.PropertyButton {...fields.dueDate} />
        </PageCardRow>
      </PageCardContent>
      <PageCardFooter className="grid grid-cols-2 gap-2">
        <AddTaskReviewerButton taskId={taskId} />
        <AddTaskIntegrationButton taskId={taskId} />
      </PageCardFooter>
    </PageCard>
  )
}
