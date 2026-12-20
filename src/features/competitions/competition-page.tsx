import { useObjectActivity } from "@/features/shared/object-activity"
import { Page, PAGE_CONTENT_PADDING_SCROLL } from "@/components/layout/page"
import { CompetitionDetailsCard } from "@/features/competitions/components/details-card"
import { CompetitionPeopleCard } from "@/features/competitions/components/people-card"
import { CompetitionPropertiesCard } from "@/features/competitions/components/properties-card"
import { ObjectPageGrid } from "@/features/shared/object-page-grid"
import { DeleteObjectBar } from "@/features/shared/delete-object-bar"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { useMutation, useQuery } from "convex/react"
import { useNavigate } from "@tanstack/react-router"
import { toast } from "sonner"

export function CompetitionPage({
  competitionId,
}: {
  competitionId: Id<"competitions">
}) {
  const navigate = useNavigate()
  const deleteCompetition = useMutation(
    api.competitions.mutations.deleteCompetition
  )
  const comp = useQuery(api.competitions.queries.getPageRoot, {
    id: competitionId,
  })

  const target = { type: "competitions", id: competitionId } as const
  const activity = useObjectActivity(target, comp)

  return (
    <Page.Shell
      title={comp?.name ?? "Competition"}
      contentClassName={PAGE_CONTENT_PADDING_SCROLL}
    >
      <Page.EntityState
        value={comp}
        loadingMessage="Loading competition…"
        emptyMessage="Competition not found."
      >
        {(comp) => (
          <ObjectPageGrid>
            <CompetitionDetailsCard progress={activity.progress} comp={comp} />
            <CompetitionPropertiesCard comp={comp} />
            <CompetitionPeopleCard comp={comp} />
            {activity.cards}
            {comp.canDelete ? (
              <DeleteObjectBar
                objectLabel="competition"
                description="This permanently removes the competition and all of its owned work."
                confirmationDescription="All phases, tasks, comments, updates, linked resources, organiser invites, and draft sponsorship auctions belonging to it will also be deleted. Historical sponsorship auctions will be retained without the competition link."
                onDelete={async () => {
                  await deleteCompetition({ id: competitionId })
                  toast.success("Competition deleted")
                  await navigate({ to: "/competitions" })
                }}
              />
            ) : null}
          </ObjectPageGrid>
        )}
      </Page.EntityState>
    </Page.Shell>
  )
}
