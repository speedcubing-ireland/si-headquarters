import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "@/components/ui/collapsible"
import {
  Item,
  ItemContent,
  ItemTitle,
  ItemDescription,
  ItemActions,
} from "@/components/ui/item"
import { ChevronDown, ChevronRight } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { SponsorInlineLoading } from "@/plugins/sponsor/components/sponsor-ui"
import { formatDateTime } from "@/lib/format/dates"
import {
  auctionFrameworkLabel,
  isProxyAuctionFramework,
} from "@/convex/plugins/sponsor/lib/types"
import {
  formatAuctionTablePrice,
  formatCurrencyFromCents,
  sponsorshipStateBadgeVariant,
  sponsorshipStateLabel,
} from "@/plugins/sponsor/lib/sponsorship-ui"
import type { ManagerAuction } from "../manager-types"
import {
  useSponsors,
  useSponsorshipAuctionManagerView,
} from "../../hooks/use-sponsorship"
import { attachSponsorNames } from "../sponsorship-admin-derivations"
import { AuctionBidStatusSection } from "./auction-bid-status-section"

export function AuctionTable({
  rows,
  selectedId,
  onSelect,
}: {
  rows: ManagerAuction[]
  selectedId?: ManagerAuction["id"]
  onSelect: (auction: ManagerAuction) => void
}) {
  const { sponsors } = useSponsors(rows.some((row) => row.state === "closed"))
  const names = new Map(sponsors.map((sponsor) => [sponsor.id, sponsor.name]))
  const { managerView, isLoading } = useSponsorshipAuctionManagerView(
    selectedId ?? null
  )
  return (
    <Card className="gap-0 divide-y py-0">
      {rows.map((auction) => {
        const {
          id,
          framework,
          state,
          subjectName,
          startsAt,
          endsAt,
          winnerSponsorId,
        } = auction
        const selected = id === selectedId
        const closed = state === "closed"
        const active = state === "active"
        const { amountCents, showWinningBidLabel } =
          formatAuctionTablePrice(auction)
        const price = formatCurrencyFromCents(amountCents, auction.currency)
        const priceLabel = showWinningBidLabel
          ? "Final price"
          : active &&
              isProxyAuctionFramework(framework) &&
              auction.currentPriceCents !== undefined
            ? "Current price"
            : "Minimum"
        const action = closed
          ? selected
            ? "Hide details"
            : "Details"
          : active
            ? "View responses"
            : state === "draft"
              ? "Continue draft"
              : "Edit schedule"
        const trigger = (
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${action} for ${subjectName}`}
            onClick={
              closed
                ? undefined
                : () => {
                    onSelect(auction)
                  }
            }
          >
            {action}
            {selected ? <ChevronDown /> : <ChevronRight />}
          </Button>
        )
        const row = (
          <Item>
            <ItemContent className="min-w-40">
              <ItemTitle className="flex-wrap wrap-anywhere">
                {subjectName}
                {!closed ? (
                  <Badge variant={sponsorshipStateBadgeVariant(state)}>
                    {sponsorshipStateLabel(state)}
                  </Badge>
                ) : null}
              </ItemTitle>
              <ItemDescription>
                {auctionFrameworkLabel(framework)}
                {!closed || showWinningBidLabel
                  ? ` · ${priceLabel} ${price}`
                  : null}
              </ItemDescription>
            </ItemContent>
            <ItemContent className="basis-full @3xl/main:basis-1/3">
              {closed ? (
                <ItemTitle>
                  {winnerSponsorId !== undefined
                    ? (names.get(winnerSponsorId) ?? "Unknown sponsor")
                    : "No winner"}
                </ItemTitle>
              ) : null}
              <ItemDescription>
                {closed
                  ? "Ended"
                  : active
                    ? "Ends"
                    : state === "draft"
                      ? "Planned start"
                      : "Starts"}{" "}
                {formatDateTime(closed || active ? endsAt : startsAt)}
              </ItemDescription>
            </ItemContent>
            <ItemActions className="ml-auto @3xl/main:w-36 @3xl/main:justify-end">
              {closed ? (
                <CollapsibleTrigger asChild>{trigger}</CollapsibleTrigger>
              ) : (
                trigger
              )}
            </ItemActions>
          </Item>
        )
        if (!closed) return <div key={id}>{row}</div>
        return (
          <Collapsible
            key={id}
            open={selected}
            onOpenChange={() => {
              onSelect(auction)
            }}
          >
            {row}
            <CollapsibleContent className="space-y-3 px-4 pb-3">
              <p className="text-xs text-muted-foreground">
                Started {formatDateTime(startsAt)} · Minimum{" "}
                {formatCurrencyFromCents(
                  auction.startPriceCents,
                  auction.currency
                )}
              </p>
              {isLoading ? (
                <SponsorInlineLoading />
              ) : managerView ? (
                <AuctionBidStatusSection
                  closed
                  outcomes={attachSponsorNames(
                    managerView.sponsorOutcomes,
                    (sponsorId) => names.get(sponsorId) ?? "Unknown sponsor"
                  )}
                />
              ) : null}
            </CollapsibleContent>
          </Collapsible>
        )
      })}
    </Card>
  )
}
