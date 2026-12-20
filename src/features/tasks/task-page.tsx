import { ObjectPageGrid } from "@/features/shared/object-page-grid"
import { Page, PAGE_CONTENT_PADDING_SCROLL } from "@/components/layout/page"
import { TaskIntegrationsSection } from "@/features/integrations/task-integrations-section"
import { FlowView } from "@/features/subtasks/flow-view"
import { useChildQuery } from "@/hooks/convex/use-child-query"
import { useConfiguredToday } from "@/hooks/use-configured-today"
import { SubtaskViewContent } from "@/features/subtasks/subtask-view"
import { TaskBlockersCard } from "@/features/tasks/components/task-blockers-card"
import { TaskDetailsCard } from "@/features/tasks/components/task-details-card"
import { TaskPendingReminders } from "@/features/tasks/components/task-reminders"
import { TaskPropertiesCard } from "@/features/tasks/components/task-properties-card"
import { TaskReviewCard } from "@/features/tasks/components/task-review-card"
import { CommentsCardContainer } from "@/features/comments/comments-card-container"
import { DeleteObjectBar } from "@/features/shared/delete-object-bar"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { useMutation, useQuery } from "convex/react"
import { useNavigate } from "@tanstack/react-router"
import { toast } from "sonner"

export function Task({ taskId }: { taskId: Id<"tasks"> }) {
  const navigate = useNavigate()
  const deleteTask = useMutation(api.tasks.mutations.deleteTask)
  const root = useQuery(api.tasks.queries.getPageRoot, {
    id: taskId,
  })

  const target = { type: "tasks", id: taskId } as const
  const comments = useChildQuery(api.comments.queries.list, { target }, root)

  const today = useConfiguredToday()
  const related = useChildQuery(
    api.tasks.queries.getRelatedWork,
    { id: taskId, today },
    root
  )
  const integrations = useChildQuery(
    api.integrations.taskIntegrations.queries.listForTask,
    { taskId },
    root
  )

  const breadcrumbs = root?.breadcrumbs
  const header =
    breadcrumbs && breadcrumbs.length > 0 ? (
      <Page.Breadcrumbs
        items={breadcrumbs.map((i) => ({
          key: i.id,
          label: i.name,
          to:
            i.type === "tasks"
              ? "/tasks/$id"
              : i.type === "projects"
                ? "/projects/$id"
                : "/competitions/$id",
          params: { id: i.id },
        }))}
      />
    ) : (
      <Page.Title>Task</Page.Title>
    )

  return (
    <Page.Root>
      <Page.Header>{header}</Page.Header>
      <Page.Content className={PAGE_CONTENT_PADDING_SCROLL}>
        <Page.EntityState
          value={root}
          loadingMessage="Loading task…"
          emptyMessage="Task not found."
        >
          {(root) => (
            <ObjectPageGrid>
              <TaskPendingReminders reminders={root.reminders} />
              <TaskDetailsCard taskDetails={root} />
              <TaskIntegrationsSection integrations={integrations} />
              <TaskPropertiesCard properties={root} />
              <TaskBlockersCard taskId={taskId} blockers={related?.blockers} />
              <TaskReviewCard
                taskReviewDetails={root.reviewDetails}
                taskId={taskId}
              />
              {related?.children.kind === "flow" ? (
                <FlowView flow={related.children.view} />
              ) : (
                <SubtaskViewContent view={related?.children.view} />
              )}
              <CommentsCardContainer target={target} data={comments} />
              {root.canDelete ? (
                <DeleteObjectBar
                  objectLabel="task"
                  description="This permanently removes the task and everything nested beneath it."
                  confirmationDescription="All subtasks, comments, reminders, reviews, blockers, and integrations belonging to it will also be deleted."
                  onDelete={async () => {
                    await deleteTask({ id: taskId })
                    toast.success("Task deleted")
                    await navigate({ to: "/tasks" })
                  }}
                />
              ) : null}
            </ObjectPageGrid>
          )}
        </Page.EntityState>
      </Page.Content>
    </Page.Root>
  )
}
