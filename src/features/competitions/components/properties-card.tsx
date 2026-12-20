import type { CompetitionPageData } from "@/features/shared/page-data"
import { api } from "@/convex/_generated/api"
import { PhasePropertyRow } from "@/features/shared/phase-property-row"
import { useMutation } from "convex/react"
import { InfoIcon } from "lucide-react"
import { ObjectLinkedResourcesFooter } from "@/features/integrations/object-linked-resources-footer"
import {
  PageCard,
  PageCardContent,
  PageCardFooter,
} from "@/components/page-card"
import { CompetitionPluginProperties } from "@/plugins/competition-properties"

export function CompetitionPropertiesCard({
  comp,
}: {
  comp: CompetitionPageData
}) {
  const setCompPhase = useMutation(api.competitions.mutations.setCompPhase)

  const { _id: competitionId, phase } = comp

  return (
    <PageCard title="Properties" icon={<InfoIcon className="size-4" />}>
      <PageCardContent>
        <PhasePropertyRow
          owner={{ type: "competitions", id: comp._id }}
          phaseId={comp.phaseId}
          selectedPhase={phase}
          onChange={(phaseId) => {
            void setCompPhase({
              id: comp._id,
              phaseId,
            })
          }}
        />
        <CompetitionPluginProperties competitionId={competitionId} />
      </PageCardContent>
      <PageCardFooter className="flex flex-col items-start gap-2">
        <ObjectLinkedResourcesFooter
          object={{ type: "competitions", id: competitionId }}
        />
      </PageCardFooter>
    </PageCard>
  )
}
