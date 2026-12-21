import { describe, expect, test } from "vitest"
import { api, components } from "@/convex/_generated/api"
import type { SponsorshipAuctionFramework } from "../lib/types"
import {
  createSponsorTestHarness,
  seedSponsorAuctionAccess,
  seedSponsorSession,
  seedSponsorshipManager,
} from "../testing/sponsorHarness.testSupport"

const auctions = api.plugins.sponsor.portal.auctions
const frameworks = ["first_sealed", "vickrey", "ebay_proxy"] as const

async function setup(framework: SponsorshipAuctionFramework) {
  const t = createSponsorTestHarness()
  const { auctionId, sponsorId, sessionToken } = await seedSponsorAuctionAccess(
    t,
    {
      auctionState: "active",
    }
  )
  const other = await seedSponsorSession(t, {
    email: "other@example.com",
    sessionToken: "other-session",
  })
  await t.run(async (ctx) => {
    await ctx.db.patch("sponsorshipAuctions", auctionId, {
      framework,
      endsAt: Date.now() + 3_600_000,
    })
    await ctx.db.insert("sponsorshipAuctionInvites", {
      sponsorId: other.sponsorId,
      auctionId,
      invitedById: other.ownerId,
      invitedAt: Date.now(),
    })
  })
  const read = (token = sessionToken) =>
    t.query(auctions.getAuction, {
      auctionId,
      sessionToken: token,
    })
  const bid = (token: string, amount: number) =>
    framework === "ebay_proxy"
      ? t.mutation(auctions.setMaxBid, {
          auctionId,
          sessionToken: token,
          maxAmountCents: amount,
        })
      : t.mutation(auctions.placeBid, {
          auctionId,
          sessionToken: token,
          amountCents: amount,
        })
  const close = () =>
    t.run((ctx) =>
      ctx.db.patch("sponsorshipAuctions", auctionId, {
        state: "closed",
        winnerSponsorId: sponsorId,
        settlementAmountCents:
          framework === "first_sealed"
            ? 98765
            : framework === "vickrey"
              ? 43210
              : 1000,
      })
    )
  return { t, auctionId, sponsorId, sessionToken, other, read, bid, close }
}

describe("private portal bids", () => {
  test.each(["first_sealed", "vickrey"] as const)(
    "%s shares only the final price alongside the bidder's own amount",
    async (framework) => {
      const { t, auctionId, sponsorId, sessionToken, other, read, bid, close } =
        await setup(framework)
      await bid(sessionToken, 12345)
      await bid(sessionToken, 98765)
      const result = await bid(other.sessionToken, 43210)
      expect(result).toEqual({ currentPriceCents: 1000 })
      // Even legacy event rows must never surface as sealed activity.
      await t.run((ctx) =>
        ctx.db.insert("sponsorshipBidEvents", {
          auctionId,
          sponsorId,
          amountCents: 12345,
          isAuto: false,
          createdAt: Date.now(),
        })
      )

      for (const closed of [false, true]) {
        if (closed) await close()
        for (const [token, own, outcome] of [
          [sessionToken, 98765, "winner"],
          [other.sessionToken, 43210, "not_winner"],
        ] as const) {
          const [detail, list] = await Promise.all([
            read(token),
            t.query(auctions.listAuctions, { sessionToken: token }),
          ])
          expect(detail).toMatchObject({
            myLastBidCents: own,
            events: [],
            bidHistoryVisible: false,
            privateBidHidden: false,
          })
          expect(detail).not.toHaveProperty("myMaxBidCents")
          for (const auction of [detail?.auction, list[0]]) {
            expect(auction).toMatchObject({
              minimumNextBidCents: 1000,
              sponsorBidStatus: closed ? outcome : "bid_submitted",
            })
            expect(auction).not.toHaveProperty("currentPriceCents")
            expect(auction?.settlementAmountCents).toBe(
              closed ? (framework === "vickrey" ? 43210 : 98765) : undefined
            )
            expect(auction).not.toHaveProperty("currentLeaderMaxCents")
          }
        }
      }
    }
  )

  test.each(frameworks)(
    "%s blocks impersonated reads of private amounts and both write paths",
    async (framework) => {
      const { t, auctionId, sponsorId, sessionToken, read, bid, close } =
        await setup(framework)
      await bid(sessionToken, 98765)
      const director = t.withIdentity({
        subject: await seedSponsorshipManager(t),
      })
      const link = await director.mutation(
        api.plugins.sponsor.impersonation.createLink,
        { sponsorId, reason: "Support request" }
      )
      const token = new URL(link.url).searchParams.get("token")
      if (token === null) throw new Error("Missing token")
      const impersonation = await t.mutation(
        api.plugins.sponsor.impersonation.redeemToken,
        { token }
      )
      const args = { auctionId, sessionToken: impersonation.sessionToken }
      await expect(
        t.mutation(auctions.placeBid, { ...args, amountCents: 2000 })
      ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } })
      await expect(
        t.mutation(auctions.setMaxBid, { ...args, maxAmountCents: 3000 })
      ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } })

      for (const closed of [false, true]) {
        if (closed) await close()
        const detail = await read(impersonation.sessionToken)
        const list = await t.query(auctions.listAuctions, {
          sessionToken: impersonation.sessionToken,
        })
        expect(detail).toMatchObject({ canBid: false, privateBidHidden: true })
        expect(detail).not.toHaveProperty("myLastBidCents")
        expect(detail).not.toHaveProperty("myMaxBidCents")
        expect(list[0]).toMatchObject({ isImpersonating: true })
        expect(list[0]?.sponsorBidStatus).toBe(
          closed ? "winner" : framework === "ebay_proxy" ? "winning" : undefined
        )
        if (framework === "ebay_proxy") {
          expect(detail?.events).toMatchObject([{ amountCents: 1000 }])
          expect(detail?.auction.currentPriceCents).toBe(1000)
        } else {
          expect(detail?.events).toEqual([])
          expect(detail?.auction.settlementAmountCents).toBe(
            closed ? (framework === "vickrey" ? 43210 : 98765) : undefined
          )
        }
      }
    }
  )

  test.each(frameworks)(
    "%s requires the submitting account and email",
    async (framework) => {
      const { t, auctionId, sessionToken, other, read, bid } =
        await setup(framework)
      await bid(sessionToken, 98765)
      const intent = await t.run((ctx) =>
        ctx.db
          .query("sponsorshipBidIntents")
          .withIndex("by_auction", (q) => q.eq("auctionId", auctionId))
          .unique()
      )
      if (!intent?.privateBidder) throw new Error("Missing private bidder")
      const own = await read()
      expect(own?.privateBidHidden).toBe(false)
      if (framework === "ebay_proxy") {
        expect(own?.myMaxBidCents).toBe(98765)
        expect((await read(other.sessionToken))?.myMaxBidCents).toBeUndefined()
      } else {
        expect(own?.myLastBidCents).toBe(98765)
      }
      const { authUserId, email } = intent.privateBidder
      await t.mutation(components.sponsorAuth.adapter.updateOne, {
        input: {
          model: "user",
          where: [{ field: "_id", value: authUserId }],
          update: { email: "replacement@example.com" },
        },
      })
      expect((await read())?.privateBidHidden).toBe(true)
      await t.mutation(components.sponsorAuth.adapter.updateOne, {
        input: {
          model: "user",
          where: [{ field: "_id", value: authUserId }],
          update: { email },
        },
      })
      await t.run((ctx) =>
        ctx.db.patch("sponsorshipBidIntents", intent._id, {
          privateBidder: { authUserId: other.sponsorAuthUserId, email },
        })
      )
      if (framework === "ebay_proxy") {
        // A direct bid must not transfer ownership of a carried-over maximum.
        await t.mutation(auctions.placeBid, {
          sessionToken,
          auctionId,
          amountCents: 2000,
        })
      }
      const hidden = await read()
      expect(hidden?.privateBidHidden).toBe(true)
      expect(hidden?.myLastBidCents).toBeUndefined()
      expect(hidden?.myMaxBidCents).toBeUndefined()
      expect(hidden?.auction.sponsorBidStatus).toBe(
        framework === "ebay_proxy" ? "winning" : "bid_submitted"
      )
    }
  )

  test.each(frameworks)(
    "%s legacy amounts are unavailable to new or edited contacts",
    async (framework) => {
      const { t, auctionId, sponsorId, read } = await setup(framework)
      const now = Date.now()
      const bidId = await t.run((ctx) =>
        ctx.db.insert("sponsorshipBidIntents", {
          auctionId,
          sponsorId,
          mode: "manual",
          amountCents: 98765,
          maxAmountCents: 98765,
          isValid: true,
          createdAt: now,
        })
      )
      expect((await read())?.myLastBidCents).toBe(98765)
      await t.run(async (ctx) => {
        const contact = await ctx.db
          .query("sponsorContacts")
          .withIndex("by_sponsor", (q) => q.eq("sponsorId", sponsorId))
          .unique()
        if (!contact) throw new Error("Missing contact")
        await ctx.db.patch("sponsorContacts", contact._id, {
          updatedAt: now + 1,
        })
        if (framework === "ebay_proxy") {
          await ctx.db.patch("sponsorshipBidIntents", bidId, {
            privateBidSetAt: now,
            createdAt: now + 2,
          })
        }
      })
      const hidden = await read()
      expect(hidden?.myLastBidCents).toBeUndefined()
      expect(hidden?.myMaxBidCents).toBeUndefined()
    }
  )

  test.each(["contact", "sponsor"])(
    "editing the %s email revokes the existing bidder session",
    async (source) => {
      const { t, sponsorId, sessionToken, read, bid } =
        await setup("first_sealed")
      await bid(sessionToken, 98765)
      const manager = t.withIdentity({
        subject: await seedSponsorshipManager(t),
      })
      const email = "replacement@example.com"
      if (source === "contact") {
        const contact = await t.run((ctx) =>
          ctx.db
            .query("sponsorContacts")
            .withIndex("by_sponsor", (q) => q.eq("sponsorId", sponsorId))
            .unique()
        )
        if (!contact) throw new Error("Missing contact")
        await manager.mutation(api.plugins.sponsor.admin.contacts.update, {
          contactId: contact._id,
          email,
        })
      } else {
        await manager.mutation(api.plugins.sponsor.admin.sponsors.update, {
          sponsorId,
          email,
        })
      }
      await expect(read()).rejects.toMatchObject({
        data: { code: "UNAUTHENTICATED" },
      })
    }
  )

  test("invalid sessions and uninvited sponsors cannot retrieve a bid", async () => {
    const { t, sessionToken, read, bid } = await setup("first_sealed")
    await bid(sessionToken, 98765)
    await expect(read("invalid")).rejects.toMatchObject({
      data: { code: "UNAUTHENTICATED" },
    })
    const stranger = await seedSponsorSession(t, {
      email: "stranger@example.com",
      sessionToken: "stranger",
    })
    await expect(read(stranger.sessionToken)).rejects.toMatchObject({
      data: { code: "FORBIDDEN" },
    })
    expect(
      await t.query(auctions.listAuctions, {
        sessionToken: stranger.sessionToken,
      })
    ).toEqual([])
  })
})
