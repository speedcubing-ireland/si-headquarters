import { Button } from "@/components/ui/button"
import type { Id } from "@/convex/_generated/dataModel"
import type { ManagerAuction, ManagerSponsor } from "../manager-types"
import { formatDateTime } from "@/lib/format/dates"
import { auctionFrameworkLabel } from "@/convex/plugins/sponsor/lib/types"
import { formatCurrencyFromCents } from "../../lib/sponsorship-ui"

export function AuctionPanelHistory({
  previousClosedAuctions,
  sponsorById,
  onViewClosedAuction,
}: {
  previousClosedAuctions: ManagerAuction[]
  sponsorById: Map<Id<"sponsors">, ManagerSponsor>
  onViewClosedAuction: (auctionId: Id<"sponsorshipAuctions">) => void
}) {
  if (!previousClosedAuctions.length) return null
  return (
    <details className="text-sm">
      <summary className="cursor-pointer py-2 font-medium">
        Previous auctions ({previousClosedAuctions.length})
      </summary>
      <ul className="divide-y">
        {previousClosedAuctions.map((row) => (
          <li
            key={row.id}
            className="flex items-center justify-between gap-3 py-2"
          >
            <div>
              <p>
                {row.subjectName} ·{" "}
                {row.winnerSponsorId !== undefined
                  ? (sponsorById.get(row.winnerSponsorId)?.name ??
                    "Unknown sponsor")
                  : "No winner"}
                {row.winnerSponsorId !== undefined &&
                row.settlementAmountCents !== undefined
                  ? ` · ${formatCurrencyFromCents(row.settlementAmountCents, row.currency)}`
                  : null}
              </p>
              <p className="text-xs text-muted-foreground">
                {auctionFrameworkLabel(row.framework)} ·{" "}
                {formatDateTime(row.endsAt)}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                onViewClosedAuction(row.id)
              }}
            >
              View
            </Button>
          </li>
        ))}
      </ul>
    </details>
  )
}
