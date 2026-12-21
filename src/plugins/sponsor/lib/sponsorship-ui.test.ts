import { describe, expect, it } from "vitest"
import {
  formatAuctionDuration,
  competitionPropertyStatusLabel,
  displayAuctionPriceCents,
  formatAuctionTablePrice,
  parseDatetimeLocalInput,
  proxyDirectBidCopy,
  proxyMaxBidCopy,
  toDatetimeLocalInput,
} from "@/plugins/sponsor/lib/sponsorship-ui"

describe("toDatetimeLocalInput", () => {
  it("returns a datetime-local string for the organisation", () => {
    const result = toDatetimeLocalInput(new Date(Date.UTC(2026, 0, 1, 12, 30)))
    expect(result).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
  })

  it("round-trips through parseDatetimeLocalInput", () => {
    const original = Date.UTC(2026, 5, 15, 9, 45)
    const str = toDatetimeLocalInput(new Date(original))
    const parsed = parseDatetimeLocalInput(str)
    expect(parsed).toBe(original)
  })
})

describe("parseDatetimeLocalInput", () => {
  it("parses a valid datetime-local string to epoch milliseconds", () => {
    const result = parseDatetimeLocalInput("2026-01-01T00:00")
    expect(typeof result).toBe("number")
    expect(result).not.toBeNull()
  })

  it("returns null for an empty string", () => {
    expect(parseDatetimeLocalInput("")).toBeNull()
  })

  it("returns null for a non-date string", () => {
    expect(parseDatetimeLocalInput("not-a-date")).toBeNull()
  })
})

describe("formatAuctionDuration", () => {
  it("formats the elapsed time in days, hours and minutes", () => {
    expect(formatAuctionDuration(105 * 60_000)).toBe("1 hour 45 minutes")
    expect(formatAuctionDuration(1500 * 60_000)).toBe("1 day 1 hour")
  })

  it("describes short bidding windows", () => {
    expect(formatAuctionDuration(30_000)).toBe("less than a minute")
  })
})

const baseAuction = {
  framework: "ebay_proxy" as const,
  state: "active" as const,
  startPriceCents: 10_000,
  currentPriceCents: 15_000,
}

describe("competitionPropertyStatusLabel", () => {
  it("uses sponsor name when provided", () => {
    expect(competitionPropertyStatusLabel("sponsor", "Acme Cubes")).toBe(
      "Acme Cubes"
    )
  })

  it("maps resolved statuses for competition properties", () => {
    expect(competitionPropertyStatusLabel("not_offered")).toBe("Not Offered")
    expect(competitionPropertyStatusLabel("none")).toBe("No Sponsor")
    expect(competitionPropertyStatusLabel("bidding")).toBe(
      "Bidding in progress"
    )
  })
})

describe("displayAuctionPriceCents", () => {
  it("uses the current price while open and settlement once closed", () => {
    expect(displayAuctionPriceCents(baseAuction)).toBe(15_000)
    expect(
      displayAuctionPriceCents({
        ...baseAuction,
        state: "closed",
        settlementAmountCents: 14_000,
      })
    ).toBe(14_000)
  })

  it("falls back to start price when no current price is set", () => {
    expect(
      displayAuctionPriceCents({
        ...baseAuction,
        currentPriceCents: undefined,
      })
    ).toBe(10_000)
  })
})

describe("formatAuctionTablePrice", () => {
  it.each(["first_sealed", "vickrey"] as const)(
    "uses only the minimum until %s settles",
    (framework) => {
      expect(
        formatAuctionTablePrice({
          ...baseAuction,
          framework,
          state: "active",
          settlementAmountCents: 14_000,
        })
      ).toEqual({ amountCents: 10_000, showWinningBidLabel: false })
      expect(
        formatAuctionTablePrice({
          ...baseAuction,
          framework,
          state: "closed",
          settlementAmountCents: 14_000,
        })
      ).toEqual({ amountCents: 14_000, showWinningBidLabel: true })
      expect(
        formatAuctionTablePrice({ ...baseAuction, framework, state: "closed" })
      ).toEqual({ amountCents: 10_000, showWinningBidLabel: false })
    }
  )

  it("uses settlement for closed auctions", () => {
    expect(
      formatAuctionTablePrice({
        ...baseAuction,
        state: "closed",
        settlementAmountCents: 14_000,
      })
    ).toEqual({ amountCents: 14_000, showWinningBidLabel: true })
  })

  it("uses current price for open proxy auctions", () => {
    expect(formatAuctionTablePrice(baseAuction)).toEqual({
      amountCents: 15_000,
      showWinningBidLabel: false,
    })
  })
})

describe("proxyDirectBidCopy", () => {
  it("tells a winning sponsor they can raise the visible price", () => {
    expect(proxyDirectBidCopy("winning")).toMatchObject({
      title: "Raise current price",
      submitLabel: "Raise current price",
      confirmationTitle: "Raise the visible price?",
    })
  })

  it("frames an outbid sponsor's visible bid as a counter bid", () => {
    expect(proxyDirectBidCopy("not_winning")).toMatchObject({
      title: "Counter bid",
      submitLabel: "Place counter bid",
    })
  })

  it("uses first-bid language when the sponsor has not bid yet", () => {
    expect(proxyDirectBidCopy("no_bid_submitted")).toMatchObject({
      title: "Place bid",
      submitLabel: "Place bid",
    })
  })
})

describe("proxyMaxBidCopy", () => {
  it("uses set language before a max bid exists", () => {
    expect(proxyMaxBidCopy(undefined)).toMatchObject({
      title: "Set max bid",
      submitLabel: "Set max bid",
    })
  })

  it("uses increase language after a max bid exists", () => {
    expect(proxyMaxBidCopy(12_500)).toMatchObject({
      title: "Increase max bid",
      submitLabel: "Increase max bid",
    })
  })
})
