import { useMutation } from "convex/react"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import type { CompetitionSponsorPropertyStatus } from "@/convex/plugins/sponsor/lib/competitionSponsorStatus"

export interface CompetitionSponsorOverride {
  status: CompetitionSponsorPropertyStatus
  manualSponsorId: Id<"sponsors"> | null
}

export function useCompetitionSponsorOverride() {
  const setManualOverride = useMutation(
    api.plugins.sponsor.admin.propertyStatus.setManualOverride
  )

  return {
    setCompetitionSponsorOverride: async (
      competitionId: Id<"competitions">,
      override: CompetitionSponsorOverride | null
    ) => {
      await setManualOverride({
        competitionId,
        status: override?.status ?? null,
        manualSponsorId: override?.manualSponsorId ?? null,
      })
    },
  }
}
