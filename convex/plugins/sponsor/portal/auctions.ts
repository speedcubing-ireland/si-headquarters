import { ConvexError, v } from "convex/values"
import { mutation, query } from "@/convex/_generated/server"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server"
import { normalizeEmail } from "../sanitize"
import { compareBidIntentChronologyWithIdTieBreak } from "../lib/auctionState"
import { placeSponsorshipBid } from "../lib/bidPlacement"
import { resolveAuctionSummaryView } from "../lib/competitionSnapshot"
import { auctionSubjectName } from "@/convex/plugins/sponsor/lib/auctionSubject"
import { getCompetitionSponsorOverride } from "@/convex/plugins/sponsor/lib/competitionSponsorOverrides"
import { resolveCompetitionSponsorPropertyStatus } from "@/convex/plugins/sponsor/lib/competitionSponsorStatus"
import {
  isProxyAuctionFramework,
  isSealedAuctionFramework,
} from "@/convex/plugins/sponsor/lib/types"
import { competitionSponsorPropertyStatus } from "@/convex/plugins/sponsor/lib/validators"
import { sendEbayAuctionOutbidEmail } from "../admin/auctions/emails"
import { scheduleAuctionClosure } from "../admin/auctions/lifecycle"
import { syncAuctionActiveReminders } from "../admin/auctions/reminders"
import { syncSponsorshipTaskDueDate } from "../admin/auctions/sponsorshipTask"
import {
  isBidHistoryVisibleToSponsor,
  isSponsorVisibleAuctionState,
} from "../lib/visibility"
import {
  listInvitedVisibleAuctions,
  requireAuctionInvite,
  requireSponsorCanBid,
  requireSponsorSession,
  sponsorAuctionListItem,
  sponsorBidEventForUI,
  toSponsorBidEventForUI,
  toSponsorAuctionListItem,
} from "./shared"

async function maybeNotifyEbayOutbid(
  ctx: MutationCtx,
  auction: Doc<"sponsorshipAuctions">,
  result: { outbidSponsorId?: Id<"sponsors">; extendedEndsAt?: number }
): Promise<void> {
  if (result.outbidSponsorId === undefined) return
  const auctionForEmail =
    result.extendedEndsAt !== undefined
      ? { ...auction, endsAt: result.extendedEndsAt }
      : auction
  await sendEbayAuctionOutbidEmail(ctx, auctionForEmail, result.outbidSponsorId)
}

async function rescheduleClosureWhenExtended(
  ctx: MutationCtx,
  auctionId: Id<"sponsorshipAuctions">,
  extendedEndsAt: number | undefined
): Promise<void> {
  if (extendedEndsAt === undefined) return
  const updatedAuction = await ctx.db.get("sponsorshipAuctions", auctionId)
  if (updatedAuction?.state !== "active") return
  await Promise.all([
    scheduleAuctionClosure(ctx, updatedAuction),
    syncAuctionActiveReminders(ctx, updatedAuction),
    syncSponsorshipTaskDueDate(ctx, updatedAuction),
  ])
}

export function sponsorBidEventLabel(input: {
  eventSponsorId: Id<"sponsors"> | undefined
  currentSponsorId: Id<"sponsors">
}): string {
  if (input.eventSponsorId === undefined) return "System"
  if (input.eventSponsorId === input.currentSponsorId) return "You"
  return "Bidder"
}

type SponsorViewer = Awaited<ReturnType<typeof requireSponsorSession>>

function ownsPrivateBid(
  viewer: SponsorViewer,
  intent: Doc<"sponsorshipBidIntents">
): boolean {
  if (intent.privateBidder === undefined) {
    // Older intents identify only the sponsor. A new or edited contact cannot inherit access.
    return (
      (viewer.contact ?? viewer.sponsor).updatedAt <=
      (intent.privateBidSetAt ?? intent.createdAt)
    )
  }
  return (
    intent.privateBidder.authUserId === viewer.user._id &&
    intent.privateBidder.email === normalizeEmail(viewer.user.email)
  )
}

async function latestValidSponsorBid(
  ctx: QueryCtx,
  auctionId: Id<"sponsorshipAuctions">,
  sponsorId: Id<"sponsors">
) {
  const intents = ctx.db
    .query("sponsorshipBidIntents")
    .withIndex("by_auction_and_sponsor", (q) =>
      q.eq("auctionId", auctionId).eq("sponsorId", sponsorId)
    )
  let latest: Doc<"sponsorshipBidIntents"> | undefined
  for await (const intent of intents) {
    if (
      intent.isValid &&
      (!latest || compareBidIntentChronologyWithIdTieBreak(intent, latest) > 0)
    ) {
      latest = intent
    }
  }
  return latest
}

async function hasValidBid(
  ctx: QueryCtx,
  auctionId: Id<"sponsorshipAuctions">
) {
  const intents = ctx.db
    .query("sponsorshipBidIntents")
    .withIndex("by_auction", (q) => q.eq("auctionId", auctionId))
  for await (const intent of intents) {
    if (intent.isValid) return true
  }
  return false
}

async function readSponsorBidState(
  ctx: QueryCtx,
  auction: Doc<"sponsorshipAuctions">,
  viewer: SponsorViewer
) {
  const sponsorId = viewer.sponsor._id
  const { isImpersonating } = viewer.session
  const isSealed = isSealedAuctionFramework(auction.framework)
  const [latestIntent, hasAnyValidBid] = await Promise.all([
    isSealed && isImpersonating
      ? undefined
      : latestValidSponsorBid(ctx, auction._id, sponsorId),
    // Only proxy prices depend on whether anyone else has bid.
    isSealed ? false : hasValidBid(ctx, auction._id),
  ])
  return {
    latestIntent,
    status: {
      sponsorId,
      hasAnyValidBid,
      hasSponsorValidBid: latestIntent !== undefined,
      isImpersonating,
    },
  }
}

export const listAuctions = query({
  args: { sessionToken: v.string() },
  returns: v.array(sponsorAuctionListItem),
  handler: async (ctx, args) => {
    const viewer = await requireSponsorSession(ctx, args.sessionToken)
    const auctionDocs = await listInvitedVisibleAuctions(
      ctx,
      viewer.sponsor._id
    )
    return Promise.all(
      auctionDocs
        .sort((a, b) => b.endsAt - a.endsAt)
        .map(async (auction) => {
          const [competition, { status }] = await Promise.all([
            auction.competitionId !== undefined
              ? ctx.db.get("competitions", auction.competitionId)
              : null,
            readSponsorBidState(ctx, auction, viewer),
          ])
          const { summary, source } = resolveAuctionSummaryView(
            auction,
            competition
          )
          return toSponsorAuctionListItem({
            auction,
            competitionName: auctionSubjectName(auction),
            competitionSummary: summary,
            competitionSummarySource: source,
            ...status,
          })
        })
    )
  },
})

export const getAuction = query({
  args: {
    sessionToken: v.string(),
    auctionId: v.id("sponsorshipAuctions"),
  },
  returns: v.union(
    v.object({
      auction: sponsorAuctionListItem,
      events: v.array(sponsorBidEventForUI),
      bidHistoryVisible: v.boolean(),
      sponsorPropertyStatus: competitionSponsorPropertyStatus,
      privateBidHidden: v.boolean(),
      myLastBidCents: v.optional(v.number()),
      myMaxBidCents: v.optional(v.number()),
      canBid: v.boolean(),
    }),
    v.null()
  ),
  handler: async (ctx, args) => {
    const viewer = await requireSponsorSession(ctx, args.sessionToken)
    const { sponsor, permissions } = viewer
    const [auction] = await Promise.all([
      ctx.db.get("sponsorshipAuctions", args.auctionId),
      requireAuctionInvite(ctx, args.auctionId, sponsor._id),
    ])
    if (!auction || !isSponsorVisibleAuctionState(auction.state)) {
      return null
    }

    const { competitionId } = auction
    const bidHistoryVisible = isBidHistoryVisibleToSponsor(auction)
    const [competition, override, events, { latestIntent, status }] =
      await Promise.all([
        competitionId !== undefined
          ? ctx.db.get("competitions", competitionId)
          : null,
        competitionId !== undefined
          ? getCompetitionSponsorOverride(ctx, competitionId)
          : null,
        bidHistoryVisible
          ? ctx.db
              .query("sponsorshipBidEvents")
              .withIndex("by_auction_and_created_at", (q) =>
                q.eq("auctionId", auction._id)
              )
              .collect()
          : [],
        readSponsorBidState(ctx, auction, viewer),
      ])
    const sponsorPropertyStatus = resolveCompetitionSponsorPropertyStatus({
      override,
      auctions: [auction],
    })
    const { summary, source } = resolveAuctionSummaryView(auction, competition)
    const privateBidHidden =
      status.isImpersonating ||
      (latestIntent !== undefined && !ownsPrivateBid(viewer, latestIntent))
    const visibleIntent = privateBidHidden ? undefined : latestIntent

    return {
      auction: toSponsorAuctionListItem({
        auction,
        competitionName: auctionSubjectName(auction),
        competitionSummary: summary,
        competitionSummarySource: source,
        ...status,
      }),
      events: events.map((event) =>
        toSponsorBidEventForUI({
          event,
          sponsorLabel: sponsorBidEventLabel({
            eventSponsorId: event.sponsorId,
            currentSponsorId: sponsor._id,
          }),
          isOwnBid: event.sponsorId === sponsor._id,
        })
      ),
      bidHistoryVisible,
      sponsorPropertyStatus,
      privateBidHidden,
      myLastBidCents: visibleIntent?.amountCents,
      myMaxBidCents: isProxyAuctionFramework(auction.framework)
        ? visibleIntent?.maxAmountCents
        : undefined,
      canBid: permissions.canBid,
    }
  },
})

export const placeBid = mutation({
  args: {
    sessionToken: v.string(),
    auctionId: v.id("sponsorshipAuctions"),
    amountCents: v.number(),
  },
  returns: v.object({
    currentPriceCents: v.number(),
    extendedEndsAt: v.optional(v.number()),
  }),
  handler: async (ctx, args) => placeBidHandler(ctx, args),
})

export const setMaxBid = mutation({
  args: {
    sessionToken: v.string(),
    auctionId: v.id("sponsorshipAuctions"),
    maxAmountCents: v.number(),
  },
  returns: v.object({
    currentPriceCents: v.number(),
    extendedEndsAt: v.optional(v.number()),
  }),
  handler: async (ctx, args) => setMaxBidHandler(ctx, args),
})

interface PlaceBidArgs {
  sessionToken: string
  auctionId: Id<"sponsorshipAuctions">
  amountCents: number
}

interface SetMaxBidArgs {
  sessionToken: string
  auctionId: Id<"sponsorshipAuctions">
  maxAmountCents: number
}

interface SponsorBidMutationResult {
  currentPriceCents: number
  extendedEndsAt?: number
}

async function submitSponsorshipBid(
  ctx: MutationCtx,
  args: {
    sessionToken: string
    auctionId: Id<"sponsorshipAuctions">
    amountCents?: number
    maxAmountCents?: number
  }
): Promise<SponsorBidMutationResult> {
  const { sponsor, user } = await requireSponsorCanBid(ctx, args.sessionToken)
  await requireAuctionInvite(ctx, args.auctionId, sponsor._id)

  const auction = await ctx.db.get("sponsorshipAuctions", args.auctionId)
  if (!auction) {
    throw new ConvexError({
      code: "NOT_FOUND",
      message: "Auction not found.",
    })
  }
  if (
    args.maxAmountCents !== undefined &&
    !isProxyAuctionFramework(auction.framework)
  ) {
    throw new ConvexError({
      code: "BAD_REQUEST",
      message: "Max bids are only available for Proxy Bidding auctions.",
    })
  }
  const result = await placeSponsorshipBid(ctx, {
    auction,
    sponsorId: sponsor._id,
    privateBidder: { authUserId: user._id, email: normalizeEmail(user.email) },
    amountCents: args.amountCents,
    maxAmountCents: args.maxAmountCents,
  })
  await rescheduleClosureWhenExtended(ctx, auction._id, result.extendedEndsAt)
  await maybeNotifyEbayOutbid(ctx, auction, result)
  return {
    currentPriceCents: result.currentPriceCents,
    extendedEndsAt: result.extendedEndsAt,
  }
}

export async function placeBidHandler(
  ctx: MutationCtx,
  args: PlaceBidArgs
): Promise<SponsorBidMutationResult> {
  return submitSponsorshipBid(ctx, args)
}

export async function setMaxBidHandler(
  ctx: MutationCtx,
  args: SetMaxBidArgs
): Promise<SponsorBidMutationResult> {
  return submitSponsorshipBid(ctx, args)
}
