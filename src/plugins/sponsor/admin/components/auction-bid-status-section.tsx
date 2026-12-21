import { CheckCircle2, Circle, Trophy } from "lucide-react"
import type { SponsorBidOutcomeDisplay } from "../types"

export function AuctionBidStatusSection({
  outcomes,
  closed,
}: {
  outcomes: SponsorBidOutcomeDisplay[]
  closed: boolean
}) {
  const submitted = outcomes.filter((row) => row.hasBid).length
  const sorted = [...outcomes].sort(
    (a, b) =>
      Number(b.isWinner) - Number(a.isWinner) ||
      a.sponsorName.localeCompare(b.sponsorName)
  )
  if (sorted.length === 0)
    return <p className="text-sm text-muted-foreground">No sponsors invited.</p>
  return (
    <section className="space-y-2 text-sm">
      <h3 className="font-medium">
        {submitted} of {sorted.length} sponsors submitted a bid
      </h3>
      <ul className="divide-y">
        {sorted.map((row) => (
          <li
            key={row.sponsorId}
            className="flex items-center justify-between gap-3 py-2"
          >
            <span className="min-w-0 wrap-anywhere">
              {row.sponsorName}
              {!row.isInvited ? " (not invited)" : null}
            </span>
            {row.isWinner ? (
              <span className="flex shrink-0 items-center gap-1.5 font-medium">
                <Trophy className="size-4" />
                Winner
              </span>
            ) : row.hasBid ? (
              <span className="flex shrink-0 items-center gap-1.5">
                <CheckCircle2 className="size-4 text-primary" />
                Bid submitted
              </span>
            ) : (
              <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
                <Circle className="size-4" />
                {closed ? "No bid" : "Awaiting bid"}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
