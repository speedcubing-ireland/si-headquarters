import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import { api, internal } from "@/convex/_generated/api"
import { getScheduledNotificationEvents } from "@/convex/notifications/dueScan.testSupport"
import {
  createSponsorAuctionTestHarness,
  type SponsorAuctionTestHarness,
} from "@/convex/plugins/sponsor/testing/auctionTestHarness.testSupport"
import { insertTestCompetition } from "@/convex/plugins/sponsor/testing/testHelpers"
import { seedDirectorUser } from "@/convex/testHelpers"

const NOW = Date.UTC(2026, 9, 1, 12, 0)
const ENDS_AT = Date.UTC(2026, 9, 10, 12, 0)

async function seedAuction(
  t: SponsorAuctionTestHarness,
  options: {
    startsAt?: number
    hasBid?: boolean
    subject?: Pick<Doc<"sponsorshipAuctions">, "subjectKind" | "customOffering">
  } = {}
) {
  return t.run(async (ctx) => {
    const managerId = await seedDirectorUser(ctx)
    const competitionId = await insertTestCompetition(ctx, {
      name: "Test Comp",
      from: "2026-12-01",
      to: "2026-12-02",
      wcaCompetitionId: "TestComp2026",
    })
    const auctionId = await ctx.db.insert("sponsorshipAuctions", {
      competitionId,
      ...options.subject,
      framework: "first_sealed",
      state: "draft",
      currency: "EUR",
      startsAt: options.startsAt ?? NOW - 60_000,
      endsAt: ENDS_AT,
      antiSnipingWindowMs: 300_000,
      antiSnipingExtendMs: 300_000,
      startPriceCents: 10_000,
      competitionSnapshot: {
        summary: {
          name: "Test Comp",
          address: "",
          startDate: "2026-12-01",
          endDate: "2026-12-02",
          eventIds: [],
        },
        source: "wca",
        fetchedAt: NOW,
      },
      createdById: managerId,
      updatedById: managerId,
      updatedAt: NOW,
    })
    if (options.hasBid === true) {
      const sponsorId = await ctx.db.insert("sponsors", {
        name: "KewbzIE",
        email: "sponsor@example.com",
        emailNormalized: "sponsor@example.com",
        active: true,
        createdById: managerId,
        updatedById: managerId,
        updatedAt: NOW,
      })
      await ctx.db.insert("sponsorshipBidIntents", {
        auctionId,
        sponsorId,
        mode: "manual",
        amountCents: 50_000,
        isValid: true,
        createdAt: NOW,
      })
    }
    return { managerId, competitionId, auctionId }
  })
}

async function startAuction(
  t: SponsorAuctionTestHarness,
  managerId: Id<"users">,
  auctionId: Id<"sponsorshipAuctions">
) {
  await t
    .withIdentity({ subject: managerId })
    .mutation(api.plugins.sponsor.admin.auctions.lifecycle.start, {
      auctionId,
    })
}

async function closeEarly(
  t: SponsorAuctionTestHarness,
  managerId: Id<"users">,
  auctionId: Id<"sponsorshipAuctions">
) {
  await t
    .withIdentity({ subject: managerId })
    .mutation(api.plugins.sponsor.admin.auctions.lifecycle.close, {
      auctionId,
    })
}

async function closeOnSchedule(
  t: SponsorAuctionTestHarness,
  auctionId: Id<"sponsorshipAuctions">
) {
  vi.setSystemTime(ENDS_AT)
  await t.mutation(
    internal.plugins.sponsor.admin.auctions.lifecycle._closeAuction,
    { auctionId }
  )
}

async function announcements(t: SponsorAuctionTestHarness) {
  return (await getScheduledNotificationEvents(t)).filter(
    (event) => event.kind === "sponsorshipAuctionClosed"
  )
}

describe("auction closed notification", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  test("names the winner when an auction closes on schedule", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, competitionId, auctionId } = await seedAuction(t, {
      hasBid: true,
    })
    await startAuction(t, managerId, auctionId)

    await closeOnSchedule(t, auctionId)

    expect(await announcements(t)).toEqual([
      {
        kind: "sponsorshipAuctionClosed",
        competitionId,
        sponsorName: "KewbzIE",
      },
    ])
  })

  test("names the winner when an auction is closed early", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, auctionId } = await seedAuction(t, { hasBid: true })
    await startAuction(t, managerId, auctionId)

    await closeEarly(t, managerId, auctionId)

    expect(await announcements(t)).toMatchObject([{ sponsorName: "KewbzIE" }])
  })

  test("reports no sponsor when there were no bids", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, auctionId } = await seedAuction(t)
    await startAuction(t, managerId, auctionId)

    await closeOnSchedule(t, auctionId)

    expect(await announcements(t)).toMatchObject([{ sponsorName: null }])
  })

  test("says nothing for an auction closed before bidding opened", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, auctionId } = await seedAuction(t, {
      startsAt: NOW + 86_400_000,
    })
    await startAuction(t, managerId, auctionId)

    await closeEarly(t, managerId, auctionId)

    expect(await announcements(t)).toEqual([])
  })

  test("says nothing for a custom auction", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, auctionId } = await seedAuction(t, {
      hasBid: true,
      subject: {
        subjectKind: "custom",
        customOffering: { name: "Banner", descriptionMarkdown: "" },
      },
    })
    await startAuction(t, managerId, auctionId)

    await closeEarly(t, managerId, auctionId)

    expect(await announcements(t)).toEqual([])
  })

  test("announces an auction only once", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, auctionId } = await seedAuction(t, { hasBid: true })
    await startAuction(t, managerId, auctionId)

    await closeEarly(t, managerId, auctionId)
    await closeEarly(t, managerId, auctionId)
    await closeOnSchedule(t, auctionId)

    expect(await announcements(t)).toHaveLength(1)
  })
})
