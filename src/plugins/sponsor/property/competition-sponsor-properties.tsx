import { HandCoinsIcon, HandshakeIcon, TriangleAlertIcon } from "lucide-react"
import { PageCardRow } from "@/components/page-card"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { useCan } from "@/features/auth"
import { useCompetitionSponsorOverride } from "@/plugins/sponsor/hooks/competition-sponsor-property"
import type { Id } from "@/convex/_generated/dataModel"
import { api } from "@/convex/_generated/api"
import { useQuery } from "convex/react"
import {
  competitionPropertyStatusLabel,
  formatEuroFromCents,
} from "@/plugins/sponsor/lib/sponsorship-ui"
import {
  SponsorPropertySelector,
  SponsorPropertyValueFace,
} from "@/plugins/sponsor/property/sponsor-property-selector"

export function CompetitionSponsorProperties({
  competitionId,
}: {
  competitionId: Id<"competitions">
}) {
  const { allowed: canManageSponsor } = useCan("access", "SponsorPortalAdmin")
  const property = useQuery(
    api.plugins.sponsor.admin.propertyStatus.getForCompetition,
    { competitionId }
  )
  const { setCompetitionSponsorOverride } = useCompetitionSponsorOverride()

  if (property === undefined) {
    return (
      <PageCardRow icon={<HandshakeIcon className="size-4" />} label="Sponsor">
        <span className="text-sm text-muted-foreground">Loading…</span>
      </PageCardRow>
    )
  }

  const displayLabel = competitionPropertyStatusLabel(
    property.status,
    property.winnerSponsorName
  )

  return (
    <>
      <PageCardRow icon={<HandshakeIcon className="size-4" />} label="Sponsor">
        <div className="flex min-w-0 items-center gap-2">
          {canManageSponsor && property.isManualOverride ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex shrink-0 text-amber-500">
                  <TriangleAlertIcon className="size-4" aria-hidden />
                  <span className="sr-only">Manual override</span>
                </span>
              </TooltipTrigger>
              <TooltipContent>Manual override</TooltipContent>
            </Tooltip>
          ) : null}
          {canManageSponsor ? (
            <SponsorPropertySelector
              displayLabel={displayLabel}
              isManualOverride={property.isManualOverride}
              status={property.status}
              winnerSponsorId={property.winnerSponsorId}
              onChange={(override) =>
                setCompetitionSponsorOverride(competitionId, override)
              }
            />
          ) : (
            <span className="text-sm">
              <SponsorPropertyValueFace
                displayLabel={displayLabel}
                showAuctionIcon={!property.isManualOverride}
              />
            </span>
          )}
        </div>
      </PageCardRow>
      {property.settlementAmountCents !== undefined && (
        <PageCardRow
          icon={<HandCoinsIcon className="size-4" />}
          label="Winning Bid"
        >
          <p className="text-sm">
            {formatEuroFromCents(property.settlementAmountCents)}
          </p>
        </PageCardRow>
      )}
    </>
  )
}
