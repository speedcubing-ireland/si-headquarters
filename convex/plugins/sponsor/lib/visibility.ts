import type { Doc } from "@/convex/_generated/dataModel"
import { isSealedAuctionFramework } from "@/convex/plugins/sponsor/lib/types"

type AuctionVisibilityInput = Pick<
  Doc<"sponsorshipAuctions">,
  "state" | "framework"
>

export function isSponsorVisibleAuctionState(
  state: Doc<"sponsorshipAuctions">["state"]
): boolean {
  return state === "scheduled" || state === "active" || state === "closed"
}

export function isBidHistoryVisibleToSponsor(
  auction: AuctionVisibilityInput
): boolean {
  if (isSealedAuctionFramework(auction.framework)) {
    return false
  }
  return auction.state === "active" || auction.state === "closed"
}

// Publish only the settled price after closure. In a Vickrey auction the
// winning sponsor's actual bid can be higher and stays private.
export function publicAuctionPrices(
  auction: Pick<
    Doc<"sponsorshipAuctions">,
    "framework" | "state" | "currentPriceCents" | "settlementAmountCents"
  >
) {
  return {
    ...(!isSealedAuctionFramework(auction.framework) && {
      currentPriceCents: auction.currentPriceCents,
    }),
    ...(auction.state === "closed" && {
      settlementAmountCents: auction.settlementAmountCents,
    }),
  }
}
