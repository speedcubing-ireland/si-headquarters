import { ConvexError, v } from "convex/values"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server"
import { requireSponsorByAuthSessionToken } from "../auth/accounts"
import type { SponsorContactPermissions } from "../lib/contacts"
import { minNextBidCents } from "../lib/bidding"
import {
  resolveSponsorBidStatus,
  type SponsorBidStatus,
} from "../lib/sponsorBidStatus"
import { isSealedAuctionFramework } from "@/convex/plugins/sponsor/lib/types"
import {
  sponsorshipAuctionFramework,
  auctionState,
} from "@/convex/plugins/sponsor/lib/validators"
import {
  sponsorshipCompetitionSummary,
  sponsorshipCompetitionSummarySource,
  type SponsorshipCompetitionSummarySource,
} from "../lib/competitionSnapshot"
import {
  auctionSubjectKind,
  resolveAuctionSubject,
} from "../lib/auctionSubject"
import {
  isSponsorVisibleAuctionState,
  publicAuctionPrices,
} from "../lib/visibility"

type SponsorCtx = QueryCtx | MutationCtx

export async function listInvitedVisibleAuctions(
  ctx: QueryCtx,
  sponsorId: Id<"sponsors">
): Promise<Doc<"sponsorshipAuctions">[]> {
  const invites = await ctx.db
    .query("sponsorshipAuctionInvites")
    .withIndex("by_sponsor", (q) => q.eq("sponsorId", sponsorId))
    .collect()
  const auctions = await Promise.all(
    invites.map((invite) => ctx.db.get("sponsorshipAuctions", invite.auctionId))
  )
  return auctions.filter((auction): auction is Doc<"sponsorshipAuctions"> => {
    if (!auction) return false
    return isSponsorVisibleAuctionState(auction.state)
  })
}

export const sponsorAuctionListItem = v.object({
  id: v.id("sponsorshipAuctions"),
  subjectKind: auctionSubjectKind,
  competitionId: v.optional(v.id("competitions")),
  competitionName: v.string(),
  offeringDescriptionMarkdown: v.optional(v.string()),
  framework: sponsorshipAuctionFramework,
  state: auctionState,
  currency: v.string(),
  competitionSummary: sponsorshipCompetitionSummary,
  competitionSummarySource: sponsorshipCompetitionSummarySource,
  startsAt: v.number(),
  endsAt: v.number(),
  startPriceCents: v.number(),
  currentPriceCents: v.optional(v.number()),
  minimumNextBidCents: v.number(),
  settlementAmountCents: v.optional(v.number()),
  isImpersonating: v.boolean(),
  sponsorBidStatus: v.optional(
    v.union(
      v.literal("winning"),
      v.literal("not_winning"),
      v.literal("winner"),
      v.literal("not_winner"),
      v.literal("bid_submitted"),
      v.literal("no_bid_submitted")
    )
  ),
})

export const sponsorSponsorshipLifecycle = v.union(
  v.literal("upcoming"),
  v.literal("ongoing"),
  v.literal("completed")
)

export const sponsorSponsorshipListItem = v.object({
  competitionId: v.id("competitions"),
  competitionName: v.string(),
  competitionSummary: sponsorshipCompetitionSummary,
  competitionSummarySource: sponsorshipCompetitionSummarySource,
  lifecycle: sponsorSponsorshipLifecycle,
  managementAuctionId: v.optional(v.id("sponsorshipAuctions")),
  acquiredVia: v.union(
    v.literal("auction_win"),
    v.literal("manual_assignment")
  ),
})

export const sponsorBidEventForUI = v.object({
  id: v.id("sponsorshipBidEvents"),
  sponsorLabel: v.string(),
  isOwnBid: v.boolean(),
  amountCents: v.number(),
  isAuto: v.boolean(),
  createdAt: v.number(),
})

export function toSponsorBidEventForUI(input: {
  event: Doc<"sponsorshipBidEvents">
  sponsorLabel: string
  isOwnBid: boolean
}) {
  return {
    id: input.event._id,
    sponsorLabel: input.sponsorLabel,
    isOwnBid: input.isOwnBid,
    amountCents: input.event.amountCents,
    isAuto: input.isOwnBid ? input.event.isAuto : true,
    createdAt: input.event.createdAt,
  }
}

export type { SponsorContactPermissions }

export async function requireSponsorSession(
  ctx: SponsorCtx,
  sessionToken: string
): ReturnType<typeof requireSponsorByAuthSessionToken> {
  const viewer = await requireSponsorByAuthSessionToken(ctx, sessionToken)
  if (!viewer.session.isImpersonating) return viewer
  return { ...viewer, permissions: { ...viewer.permissions, canBid: false } }
}

export async function requireSponsorCanBid(
  ctx: SponsorCtx,
  sessionToken: string
): ReturnType<typeof requireSponsorSession> {
  const session = await requireSponsorSession(ctx, sessionToken)
  if (!session.permissions.canBid) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "Your sponsor contact does not have permission to place bids.",
    })
  }
  return session
}

export async function requireAuctionInvite(
  ctx: SponsorCtx,
  auctionId: Id<"sponsorshipAuctions">,
  sponsorId: Id<"sponsors">
): Promise<void> {
  const invite = await ctx.db
    .query("sponsorshipAuctionInvites")
    .withIndex("by_auction_and_sponsor", (q) =>
      q.eq("auctionId", auctionId).eq("sponsorId", sponsorId)
    )
    .unique()
  if (!invite) {
    throw new ConvexError({
      code: "FORBIDDEN",
      message: "You are not invited to this auction.",
    })
  }
}

export function toSponsorAuctionListItem(input: {
  auction: Doc<"sponsorshipAuctions">
  competitionName: string
  competitionSummary: {
    name: string
    address: string
    startDate: string
    endDate: string
    competitorLimit?: number
    eventIds: string[]
  }
  competitionSummarySource: SponsorshipCompetitionSummarySource
  hasAnyValidBid: boolean
  sponsorId?: Id<"sponsors">
  hasSponsorValidBid?: boolean
  isImpersonating?: boolean
}) {
  const {
    auction,
    competitionName,
    competitionSummary,
    competitionSummarySource,
    hasAnyValidBid,
    sponsorId,
    hasSponsorValidBid,
    isImpersonating = false,
  } = input
  const isSealed = isSealedAuctionFramework(auction.framework)
  const effectiveCurrentPriceCents = hasAnyValidBid
    ? (auction.currentPriceCents ?? auction.startPriceCents)
    : null
  const minimumNextBidCents = isSealed
    ? auction.startPriceCents
    : minNextBidCents(effectiveCurrentPriceCents, auction.startPriceCents)
  let sponsorBidStatus: SponsorBidStatus | undefined
  if (sponsorId !== undefined && !(isSealed && isImpersonating)) {
    sponsorBidStatus = resolveSponsorBidStatus({
      auction,
      sponsorId,
      hasSponsorValidBid: hasSponsorValidBid === true,
    })
  } else if (sponsorId !== undefined && auction.state === "closed") {
    // Impersonation can show the result without disclosing participation.
    sponsorBidStatus =
      auction.winnerSponsorId === sponsorId ? "winner" : "not_winner"
  }

  const subject = resolveAuctionSubject(auction)
  return {
    id: auction._id,
    subjectKind: subject.kind,
    competitionId: auction.competitionId,
    competitionName,
    ...(subject.kind === "custom"
      ? { offeringDescriptionMarkdown: subject.descriptionMarkdown }
      : {}),
    framework: auction.framework,
    state: auction.state,
    currency: auction.currency,
    competitionSummary,
    competitionSummarySource,
    startsAt: auction.startsAt,
    endsAt: auction.endsAt,
    startPriceCents: auction.startPriceCents,
    minimumNextBidCents,
    isImpersonating,
    ...publicAuctionPrices(auction),
    ...(sponsorBidStatus ? { sponsorBidStatus } : {}),
  }
}
