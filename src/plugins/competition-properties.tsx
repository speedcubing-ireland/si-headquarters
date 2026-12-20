import { isFeatureEnabled } from "@/config/lib/organisation"
import type { Id } from "@/convex/_generated/dataModel"
import { CompetitionSponsorProperties } from "@/plugins/sponsor/property/competition-sponsor-properties"
import { WcaCompetitionStatusRow } from "@/plugins/wca/competition-status-row"

export function CompetitionPluginProperties({
  competitionId,
}: {
  competitionId: Id<"competitions">
}) {
  return (
    <>
      {isFeatureEnabled("wcaIntegration") && (
        <WcaCompetitionStatusRow competitionId={competitionId} />
      )}
      {isFeatureEnabled("sponsors") && (
        <CompetitionSponsorProperties competitionId={competitionId} />
      )}
    </>
  )
}
