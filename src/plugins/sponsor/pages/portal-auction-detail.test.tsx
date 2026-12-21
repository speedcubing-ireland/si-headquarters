import { useQuery } from "convex/react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, test, vi } from "vitest"
import type { Id } from "@/convex/_generated/dataModel"
import { PortalAuctionDetailPage } from "./portal-auction-detail"

vi.mock("@tanstack/react-router", () => ({ useNavigate: vi.fn() }))
vi.mock("convex/react", () => ({
  useQuery: vi.fn(),
  useAction: vi.fn(),
  useMutation: vi.fn(),
}))
vi.mock("@/plugins/sponsor/lib/sponsor-session-token", () => ({
  useRequireSponsorSession: () => ({
    sessionToken: "session",
    authPending: false,
  }),
}))
vi.mock("@/plugins/sponsor/impersonation/sponsor-impersonation-banner", () => ({
  SponsorImpersonationBanner: () => null,
}))

const auctionId = "auction" as Id<"sponsorshipAuctions">
const auction = {
  id: auctionId,
  competitionName: "Dublin Open",
  competitionSummarySource: "wca",
  competitionSummary: {
    name: "Dublin Open",
    address: "Dublin",
    startDate: "2026-09-01",
    endDate: "2026-09-02",
    eventIds: [],
  },
  startPriceCents: 1000,
  minimumNextBidCents: 1000,
  currentPriceCents: 98765,
  settlementAmountCents: 43210,
  endsAt: Date.now(),
}

describe("private bids in the sponsor portal", () => {
  test.each(["first_sealed", "vickrey"])(
    "%s shows the bidder's amount and the public final price after close",
    (framework) => {
      vi.mocked(useQuery).mockReturnValue({
        auction: {
          ...auction,
          framework,
          state: "closed",
          sponsorBidStatus: "winner",
        },
        events: [],
        myLastBidCents: framework === "vickrey" ? 56789 : 43210,
        privateBidHidden: false,
        canBid: true,
      })
      const html = renderToStaticMarkup(
        <PortalAuctionDetailPage auctionId={auctionId} />
      )
      expect(html).toContain("Winner")
      if (framework === "vickrey") expect(html).toContain("567.89")
      expect(html).toContain("Final price")
      expect(html).not.toContain("987.65")
      expect(html).toContain("432.10")
      expect(html).not.toContain("Winning bid")
      expect(html).not.toContain("until auction close")
    }
  )

  test.each(["first_sealed", "vickrey", "ebay_proxy"])(
    "%s does not render private amounts or bid controls during impersonation",
    (framework) => {
      vi.mocked(useQuery).mockReturnValue({
        auction: {
          ...auction,
          framework,
          state: "active",
          isImpersonating: true,
        },
        events: [],
        privateBidHidden: true,
        canBid: false,
        myLastBidCents: 12345,
        myMaxBidCents: 78912,
      })
      const html = renderToStaticMarkup(
        <PortalAuctionDetailPage auctionId={auctionId} />
      )
      expect(html).toContain("bidding is disabled during impersonation")
      expect(html).not.toContain("123.45")
      expect(html).not.toContain("789.12")
      expect(html).not.toContain("<input")
      if (framework === "ebay_proxy") expect(html).toContain("987.65")
    }
  )
})
