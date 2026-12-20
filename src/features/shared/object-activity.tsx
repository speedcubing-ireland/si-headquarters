import { api } from "@/convex/_generated/api"
import type { CompetitionOrProjectRef } from "@/convex/utils"
import { useChildQuery } from "@/hooks/convex/use-child-query"
import { useConfiguredToday } from "@/hooks/use-configured-today"
import { EditPhasesButton } from "@/features/phases/edit-phases-dialog"
import { SubtaskViewContent } from "@/features/subtasks/subtask-view"
import { CurrentUpdateCard } from "@/features/updates/current-update-card"
import { CommentsCardContainer } from "@/features/comments/comments-card-container"

export function useObjectActivity(
  target: CompetitionOrProjectRef,
  parent: object | null | undefined
) {
  const today = useConfiguredToday()
  const update = useChildQuery(
    api.updates.queries.getCurrent,
    { object: target },
    parent
  )
  const comments = useChildQuery(api.comments.queries.list, { target }, parent)
  const subtaskView = useChildQuery(
    api.tasks.queries.getSubtaskView,
    { owner: target, today },
    parent
  )

  return {
    progress: subtaskView?.currentPhaseProgress,
    cards: (
      <>
        <CurrentUpdateCard
          details={update}
          object={target}
          title={
            target.type === "projects" ? "Project update" : "Competition update"
          }
        />
        <SubtaskViewContent
          view={subtaskView}
          toolbarActions={<EditPhasesButton view={subtaskView} />}
        />
        <CommentsCardContainer target={target} data={comments} />
      </>
    ),
  }
}
