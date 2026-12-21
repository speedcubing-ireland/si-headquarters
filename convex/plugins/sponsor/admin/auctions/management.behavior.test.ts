import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import type { Id } from "@/convex/_generated/dataModel"
import { api } from "@/convex/_generated/api"
import { insertTestCompetition } from "@/convex/plugins/sponsor/testing/testHelpers"
import { seedDirectorUser } from "@/convex/testHelpers"
import {
  createSponsorAuctionTestHarness,
  type SponsorAuctionTestHarness,
} from "@/convex/plugins/sponsor/testing/auctionTestHarness.testSupport"
import { defaultSponsorshipCurrency } from "@/convex/plugins/sponsor/lib/currency"

async function seedAuctionPrereqs(t: SponsorAuctionTestHarness): Promise<{
  managerId: Id<"users">
  competitionId: Id<"competitions">
  sponsorId: Id<"sponsors">
}> {
  return t.run(async (ctx) => {
    const managerId = await seedDirectorUser(ctx)
    const competitionId = await insertTestCompetition(ctx, {
      name: "Auction Comp",
      from: "2026-09-01",
      to: "2026-09-02",
      organisers: [managerId],
    })
    const sponsorId = await ctx.db.insert("sponsors", {
      name: "Sponsor A",
      email: "sponsor-a@example.com",
      emailNormalized: "sponsor-a@example.com",
      active: true,
      createdById: managerId,
      updatedById: managerId,
      updatedAt: Date.now(),
    })
    return { managerId, competitionId, sponsorId }
  })
}

describe("auction management behavior", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  test("create auction stores record in draft state with competition snapshot", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, competitionId, sponsorId } = await seedAuctionPrereqs(t)
    const manager = t.withIdentity({ subject: managerId })

    const now = Date.now()
    const startPriceCents = 5000
    const auctionId = await manager.mutation(
      api.plugins.sponsor.admin.auctions.management.create,
      {
        subject: { kind: "hq_competition", competitionId },
        startsAt: now + 86_400_000,
        endsAt: now + 172_800_000,
        startPriceCents,
        invitedSponsorIds: [sponsorId],
      }
    )

    const doc = await t.run((ctx) =>
      ctx.db.get("sponsorshipAuctions", auctionId)
    )
    expect(doc?.state).toBe("draft")
    expect(doc?.framework).toBe("first_sealed")
    expect(doc?.currency).toBe(defaultSponsorshipCurrency())
    expect(doc?.startPriceCents).toBe(startPriceCents)
    expect(doc?.competitionSnapshot).toBeTruthy()
    expect(doc?.competitionId).toBe(competitionId)
  })

  test("a deleted sponsor cannot be invited to a new auction", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, sponsorId } = await seedAuctionPrereqs(t)
    await t.run((ctx) => ctx.db.delete("sponsors", sponsorId))
    const manager = t.withIdentity({ subject: managerId })
    const now = Date.now()

    await expect(
      manager.mutation(api.plugins.sponsor.admin.auctions.management.create, {
        subject: {
          kind: "custom",
          name: "Livestream",
          descriptionMarkdown: "",
        },
        startsAt: now,
        endsAt: now + 60_000,
        startPriceCents: 5000,
        invitedSponsorIds: [sponsorId],
      })
    ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } })
  })

  test("a draft with an expired bidding window cannot launch", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, sponsorId } = await seedAuctionPrereqs(t)
    const manager = t.withIdentity({ subject: managerId })
    const now = Date.now()
    const auctionId = await manager.mutation(
      api.plugins.sponsor.admin.auctions.management.create,
      {
        subject: {
          kind: "custom",
          name: "Livestream",
          descriptionMarkdown: "",
        },
        startsAt: now - 60_000,
        endsAt: now,
        startPriceCents: 5000,
        invitedSponsorIds: [sponsorId],
      }
    )

    await expect(
      manager.mutation(api.plugins.sponsor.admin.auctions.lifecycle.start, {
        auctionId,
      })
    ).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } })
    const auction = await t.run((ctx) =>
      ctx.db.get("sponsorshipAuctions", auctionId)
    )
    expect(auction?.state).toBe("draft")
  })

  test("wca-direct drafts start with pending snapshot data", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, sponsorId } = await seedAuctionPrereqs(t)
    const manager = t.withIdentity({ subject: managerId })

    const now = Date.now()
    const auctionId = await manager.mutation(
      api.plugins.sponsor.admin.auctions.management.create,
      {
        subject: {
          kind: "wca_competition",
          wcaCompetitionId: "IrishChampionship2026",
        },
        startsAt: now + 86_400_000,
        endsAt: now + 172_800_000,
        startPriceCents: 5000,
        invitedSponsorIds: [sponsorId],
      }
    )

    const doc = await t.run((ctx) =>
      ctx.db.get("sponsorshipAuctions", auctionId)
    )
    expect(doc?.competitionSnapshot?.source).toBe("wca_pending")

    await expect(
      manager.mutation(api.plugins.sponsor.admin.auctions.lifecycle.start, {
        auctionId,
      })
    ).rejects.toBeTruthy()
  })

  test("custom associated competitions do not consume the competition auction slot", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, competitionId, sponsorId } = await seedAuctionPrereqs(t)
    const manager = t.withIdentity({ subject: managerId })

    const now = Date.now()
    const customAuctionId = await manager.mutation(
      api.plugins.sponsor.admin.auctions.management.create,
      {
        subject: {
          kind: "custom",
          associatedCompetitionId: competitionId,
          name: "Livestream sponsor",
          descriptionMarkdown: "Sponsor the stream overlays.",
        },
        startsAt: now + 86_400_000,
        endsAt: now + 172_800_000,
        startPriceCents: 5000,
        invitedSponsorIds: [sponsorId],
      }
    )

    const customDoc = await t.run((ctx) =>
      ctx.db.get("sponsorshipAuctions", customAuctionId)
    )
    expect(customDoc?.competitionId).toBeUndefined()
    expect(customDoc?.customOffering?.associatedCompetitionId).toBe(
      competitionId
    )

    await expect(
      manager.mutation(api.plugins.sponsor.admin.auctions.management.create, {
        subject: { kind: "hq_competition", competitionId },
        startsAt: now + 86_400_000,
        endsAt: now + 172_800_000,
        startPriceCents: 5000,
        invitedSponsorIds: [sponsorId],
      })
    ).resolves.toBeTruthy()
  })

  test("update changes framework and dates in draft state", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, competitionId, sponsorId } = await seedAuctionPrereqs(t)
    const manager = t.withIdentity({ subject: managerId })

    const now = Date.now()
    const auctionId = await manager.mutation(
      api.plugins.sponsor.admin.auctions.management.create,
      {
        subject: { kind: "hq_competition", competitionId },
        startsAt: now + 86_400_000,
        endsAt: now + 172_800_000,
        startPriceCents: 5000,
        invitedSponsorIds: [sponsorId],
      }
    )

    const newStart = now + 200_000_000
    const newEnd = now + 300_000_000
    await manager.mutation(
      api.plugins.sponsor.admin.auctions.management.update,
      {
        auctionId,
        framework: "vickrey",
        startsAt: newStart,
        endsAt: newEnd,
      }
    )

    const doc = await t.run((ctx) =>
      ctx.db.get("sponsorshipAuctions", auctionId)
    )
    expect(doc?.framework).toBe("vickrey")
    expect(doc?.startsAt).toBe(newStart)
    expect(doc?.endsAt).toBe(newEnd)
  })

  test("removeBeforeOpen deletes draft auction", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, competitionId, sponsorId } = await seedAuctionPrereqs(t)
    const manager = t.withIdentity({ subject: managerId })

    const now = Date.now()
    const auctionId = await manager.mutation(
      api.plugins.sponsor.admin.auctions.management.create,
      {
        subject: { kind: "hq_competition", competitionId },
        startsAt: now + 86_400_000,
        endsAt: now + 172_800_000,
        startPriceCents: 5000,
        invitedSponsorIds: [sponsorId],
      }
    )

    await manager.mutation(
      api.plugins.sponsor.admin.auctions.management.removeBeforeOpen,
      { auctionId }
    )

    const doc = await t.run((ctx) =>
      ctx.db.get("sponsorshipAuctions", auctionId)
    )
    expect(doc).toBeNull()
  })

  test("removeBeforeOpen rejects active auctions", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, competitionId } = await seedAuctionPrereqs(t)
    const manager = t.withIdentity({ subject: managerId })

    const now = Date.now()
    const auctionId = await t.run(async (ctx) =>
      ctx.db.insert("sponsorshipAuctions", {
        competitionId,
        framework: "first_sealed",
        state: "active",
        currency: "EUR",
        startsAt: now - 86_400_000,
        endsAt: now + 86_400_000,
        antiSnipingWindowMs: 300_000,
        antiSnipingExtendMs: 300_000,
        startPriceCents: 5000,
        competitionSnapshot: {
          summary: {
            name: "Auction Comp",
            address: "",
            startDate: "2026-09-01",
            endDate: "2026-09-02",
            eventIds: [],
          },
          source: "competition_record",
          fetchedAt: now,
        },
        createdById: managerId,
        updatedById: managerId,
        updatedAt: now,
      })
    )

    await expect(
      manager.mutation(
        api.plugins.sponsor.admin.auctions.management.removeBeforeOpen,
        {
          auctionId,
        }
      )
    ).rejects.toBeTruthy()
  })

  test("create rejects wca-direct auction when hq-linked competition already has one", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, sponsorId } = await seedAuctionPrereqs(t)
    const wcaCompetitionId = "IrishChampionship2026"
    const competitionId = await t.run((ctx) =>
      insertTestCompetition(ctx, {
        name: "Irish Championship",
        from: "2026-09-01",
        to: "2026-09-02",
        organisers: [managerId],
        wcaCompetitionId,
      })
    )
    const manager = t.withIdentity({ subject: managerId })
    const now = Date.now()

    await manager.mutation(
      api.plugins.sponsor.admin.auctions.management.create,
      {
        subject: { kind: "hq_competition", competitionId },
        startsAt: now + 86_400_000,
        endsAt: now + 172_800_000,
        startPriceCents: 5000,
        invitedSponsorIds: [sponsorId],
      }
    )

    await expect(
      manager.mutation(api.plugins.sponsor.admin.auctions.management.create, {
        subject: { kind: "wca_competition", wcaCompetitionId },
        startsAt: now + 86_400_000,
        endsAt: now + 172_800_000,
        startPriceCents: 5000,
        invitedSponsorIds: [sponsorId],
      })
    ).rejects.toBeTruthy()
  })

  test("create rejects hq auction when wca-direct auction already exists for linked wca id", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, sponsorId } = await seedAuctionPrereqs(t)
    const wcaCompetitionId = "IrishChampionship2026"
    const competitionId = await t.run((ctx) =>
      insertTestCompetition(ctx, {
        name: "Irish Championship",
        from: "2026-09-01",
        to: "2026-09-02",
        organisers: [managerId],
        wcaCompetitionId,
      })
    )
    const manager = t.withIdentity({ subject: managerId })
    const now = Date.now()

    await manager.mutation(
      api.plugins.sponsor.admin.auctions.management.create,
      {
        subject: { kind: "wca_competition", wcaCompetitionId },
        startsAt: now + 86_400_000,
        endsAt: now + 172_800_000,
        startPriceCents: 5000,
        invitedSponsorIds: [sponsorId],
      }
    )

    await expect(
      manager.mutation(api.plugins.sponsor.admin.auctions.management.create, {
        subject: { kind: "hq_competition", competitionId },
        startsAt: now + 86_400_000,
        endsAt: now + 172_800_000,
        startPriceCents: 5000,
        invitedSponsorIds: [sponsorId],
      })
    ).rejects.toBeTruthy()
  })

  test("create rejects non-positive anti-sniping settings", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, competitionId, sponsorId } = await seedAuctionPrereqs(t)
    const manager = t.withIdentity({ subject: managerId })
    const now = Date.now()

    await expect(
      manager.mutation(api.plugins.sponsor.admin.auctions.management.create, {
        subject: { kind: "hq_competition", competitionId },
        startsAt: now + 86_400_000,
        endsAt: now + 172_800_000,
        startPriceCents: 5000,
        invitedSponsorIds: [sponsorId],
        antiSnipingWindowMs: 0,
      })
    ).rejects.toBeTruthy()
    await expect(
      manager.mutation(api.plugins.sponsor.admin.auctions.management.create, {
        subject: { kind: "hq_competition", competitionId },
        startsAt: now + 86_400_000,
        endsAt: now + 172_800_000,
        startPriceCents: 5000,
        invitedSponsorIds: [sponsorId],
        antiSnipingExtendMs: -1,
      })
    ).rejects.toBeTruthy()
  })
})

describe.each(["first_sealed", "vickrey", "ebay_proxy"] as const)(
  "%s manager privacy",
  (framework) => {
    test("active and closed responses only include participation and public prices", async () => {
      vi.useFakeTimers()
      try {
        const t = createSponsorAuctionTestHarness()
        const { managerId, competitionId, sponsorId } =
          await seedAuctionPrereqs(t)
        const manager = t.withIdentity({ subject: managerId })
        const management = api.plugins.sponsor.admin.auctions.management
        const secondId = await t.run((ctx) =>
          ctx.db.insert("sponsors", {
            name: "Second sponsor",
            email: "two@example.com",
            emailNormalized: "two@example.com",
            active: true,
            createdById: managerId,
            updatedById: managerId,
            updatedAt: Date.now(),
          })
        )
        const now = Date.now()
        const auctionId = await manager.mutation(management.create, {
          subject: { kind: "hq_competition", competitionId },
          framework,
          startsAt: now - 1000,
          endsAt: now + 100000,
          startPriceCents: 5000,
          invitedSponsorIds: [sponsorId, secondId],
        })
        const proxy = framework === "ebay_proxy"
        await t.run(async (ctx) => {
          await ctx.db.patch("sponsorshipAuctions", auctionId, {
            state: "active",
            currentPriceCents: proxy ? 5500 : 87123,
            currentLeaderMaxCents: 87123,
            currentLeaderSponsorId: sponsorId,
            // Stale outcome fields must not publish a result before closure.
            settlementAmountCents: 63912,
            winnerSponsorId: sponsorId,
          })
          for (const [id, valid] of [
            [sponsorId, true],
            [sponsorId, true],
            [secondId, false],
          ] as const) {
            await ctx.db.insert("sponsorshipBidIntents", {
              auctionId,
              sponsorId: id,
              mode: proxy ? "proxy" : "manual",
              amountCents: proxy ? 54219 : 87123,
              maxAmountCents: 87123,
              privateBidder: {
                authUserId: "private-owner",
                email: "owner@example.com",
              },
              isValid: valid,
              createdAt: now,
            })
          }
        })
        await expect(
          manager.mutation(management.update, {
            auctionId,
            framework: proxy ? "first_sealed" : "ebay_proxy",
          })
        ).rejects.toThrow()
        for (const closed of [false, true]) {
          const settlement = proxy
            ? 5500
            : framework === "vickrey"
              ? 63912
              : 87123
          if (closed) {
            await t.run((ctx) =>
              ctx.db.patch("sponsorshipAuctions", auctionId, {
                state: "closed",
                winnerSponsorId: sponsorId,
                settlementAmountCents: settlement,
              })
            )
          }
          const [view, rows, history, property] = await Promise.all([
            manager.query(management.getManagerView, { auctionId }),
            manager.query(management.listForManager, {}),
            manager.query(management.listByCompetition, { competitionId }),
            manager.query(
              api.plugins.sponsor.admin.propertyStatus.getForCompetition,
              { competitionId }
            ),
          ])
          expect(view?.sponsorOutcomes).toEqual(
            expect.arrayContaining([
              { sponsorId, hasBid: true, isInvited: true, isWinner: closed },
              {
                sponsorId: secondId,
                hasBid: false,
                isInvited: true,
                isWinner: false,
              },
            ])
          )
          expect(view?.sponsorOutcomes.map((row) => row.sponsorId)).toEqual(
            [sponsorId, secondId].sort()
          )
          expect(view).not.toHaveProperty("intentCount")
          expect(view).not.toHaveProperty("eventCount")
          for (const row of [view?.auction, rows[0], history[0]]) {
            expect(row?.winnerSponsorId).toBe(closed ? sponsorId : undefined)
            expect(row?.currentPriceCents).toBe(proxy ? 5500 : undefined)
            expect(row?.currentLeaderSponsorId).toBe(
              proxy ? sponsorId : undefined
            )
            expect(row?.settlementAmountCents).toBe(
              closed ? settlement : undefined
            )
          }
          expect(property.settlementAmountCents).toBe(
            closed ? settlement : undefined
          )
          expect(
            JSON.stringify(
              { view, rows, history, property },
              (key, value: unknown) =>
                key === "settlementAmountCents" ? undefined : value
            )
          ).not.toMatch(
            /:(87123|54219|63912)\b|private-owner|owner@example.com|currentLeaderMaxCents|winningBidId|latestValidBid/
          )
        }
      } finally {
        vi.clearAllTimers()
        vi.useRealTimers()
      }
    })
  }
)
