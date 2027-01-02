import { cancelScheduledFunction } from "@/convex/utils"
import { ConvexError, v } from "convex/values"
import { internalMutation, mutation } from "@/convex/_generated/server"
import type { Doc } from "@/convex/_generated/dataModel"
import type { MutationCtx } from "@/convex/_generated/server"
import { internal } from "@/convex/_generated/api"
import { scheduleNotificationEvent } from "@/convex/notifications/events"
import { requireSponsorPortalAdmin } from "@/convex/permissions/principal"
import { resolveAuctionOutcome } from "../../lib/auctionState"
import { resolveAuctionStartTargetState } from "../../lib/lifecycle"
import { shouldSkipAuctionActiveReminder } from "../../lib/sponsorBidStatus"
import {
  requireNoOpenAuctionForCompetition,
  requireNoOpenAuctionForWcaCompetition,
  type SponsorshipReadinessSnapshot,
} from "./shared"
import { resolveAuctionSubject } from "../../lib/auctionSubject"
import {
  cacheCompetitionFallbackSnapshot,
  scheduleCompetitionSnapshotRefresh,
} from "./competitionSnapshot"
import {
  sendAuctionActiveReminderEmail,
  sendAuctionClosureEmails,
  sendAuctionScheduledEmails,
  sendAuctionStartedEmails,
} from "./emails"
import { repairEmailDispatches } from "../../emails/send"
import {
  isCanonicalAuctionActiveReminder,
  markReminderSent,
  markReminderSkipped,
  syncAuctionActiveReminders,
} from "./reminders"
import { isExpectedPendingSchedule } from "./scheduledFunctions"
import {
  restoreSponsorshipTaskDueDate,
  syncSponsorshipTaskDueDate,
} from "./sponsorshipTask"

function buildReadinessSnapshot(
  competition: Doc<"competitions">
): SponsorshipReadinessSnapshot {
  const warnings: string[] = []
  if (competition.people.compLead === null) {
    warnings.push("Competition lead is not set.")
  }
  if (competition.people.leadDelegate === null) {
    warnings.push("Lead delegate is not set.")
  }
  if (
    competition.compDates.from === null ||
    competition.compDates.from.length === 0
  ) {
    warnings.push("Competition start date is not set.")
  }
  return {
    checkedAt: Date.now(),
    warnings,
  }
}

/**
 * Validate that an auction is ready to open and return its readiness snapshot,
 * branching on subject kind:
 * - hq_competition: must be WCA-linked and synced (the original behaviour).
 * - wca_competition: must have a WCA-sourced snapshot.
 * - custom: always ready (the offering details are entered by the admin).
 */
async function assertAuctionStartReadiness(
  ctx: MutationCtx,
  auction: Doc<"sponsorshipAuctions">
): Promise<SponsorshipReadinessSnapshot> {
  const subject = resolveAuctionSubject(auction)

  if (subject.kind === "custom") {
    return { checkedAt: Date.now(), warnings: [] }
  }

  if (subject.kind === "wca_competition") {
    if (auction.competitionSnapshot?.source !== "wca") {
      throw new ConvexError({
        code: "PRECONDITION_FAILED",
        message:
          "Competition details are not synced from WCA yet. Refresh competition data before opening.",
      })
    }
    await requireNoOpenAuctionForWcaCompetition(
      ctx,
      subject.wcaCompetitionId,
      auction._id
    )
    return { checkedAt: Date.now(), warnings: [] }
  }

  const competition = await ctx.db.get("competitions", subject.competitionId)
  if (competition === null) {
    throw new ConvexError({
      code: "NOT_FOUND",
      message: "Competition not found.",
    })
  }
  const wcaCompetitionId = competition.wcaCompetitionId
  if (wcaCompetitionId === undefined || wcaCompetitionId.length === 0) {
    throw new ConvexError({
      code: "PRECONDITION_FAILED",
      message:
        "Competition must be linked to a WCA competition before starting sponsorship.",
    })
  }
  await cacheCompetitionFallbackSnapshot(ctx, { auction, competition })
  if (auction.competitionSnapshot?.source !== "wca") {
    throw new ConvexError({
      code: "PRECONDITION_FAILED",
      message:
        "Competition details are not synced from WCA yet. Refresh competition data before opening.",
    })
  }
  await requireNoOpenAuctionForCompetition(
    ctx,
    subject.competitionId,
    auction._id
  )
  return buildReadinessSnapshot(competition)
}

/** Tells the competition's Discord channel who won its sponsorship. */
async function announceAuctionResult(
  ctx: MutationCtx,
  auction: Doc<"sponsorshipAuctions">
): Promise<void> {
  const subject = resolveAuctionSubject(auction)
  if (subject.kind !== "hq_competition") return
  let sponsorName: string | null = null
  if (auction.winnerSponsorId !== undefined) {
    const sponsor = await ctx.db.get("sponsors", auction.winnerSponsorId)
    // Saying there was no sponsor would be wrong.
    if (sponsor === null) return
    sponsorName = sponsor.name
  }
  await scheduleNotificationEvent(ctx, {
    kind: "sponsorshipAuctionClosed",
    competitionId: subject.competitionId,
    sponsorName,
  })
}

export async function closeAuctionInternal(
  ctx: MutationCtx,
  auction: Doc<"sponsorshipAuctions">
): Promise<void> {
  if (auction.state === "closed") return
  const intents = await ctx.db
    .query("sponsorshipBidIntents")
    .withIndex("by_auction", (q) => q.eq("auctionId", auction._id))
    .collect()
  const validIntents = intents.filter((intent) => intent.isValid)
  const outcome = resolveAuctionOutcome({
    auction,
    validIntents,
  })
  const outcomePatch: Pick<
    Doc<"sponsorshipAuctions">,
    "settlementAmountCents" | "winnerSponsorId" | "winningBidId"
  > = outcome.kind === "winner"
    ? {
        winnerSponsorId: outcome.winnerSponsorId,
        winningBidId: outcome.winningBidId,
        settlementAmountCents: outcome.settlementAmountCents,
      }
    : {
        winnerSponsorId: undefined,
        winningBidId: undefined,
        settlementAmountCents: undefined,
      }

  const now = Date.now()
  await ctx.db.patch("sponsorshipAuctions", auction._id, {
    state: "closed",
    ...outcomePatch,
    // Both result pages use endsAt, including when a manager ends bidding early.
    ...(auction.state === "active" && now < auction.endsAt && { endsAt: now }),
    updatedAt: now,
  })

  const closedAuction = await ctx.db.get("sponsorshipAuctions", auction._id)
  if (closedAuction) {
    await sendAuctionClosureEmails(ctx, closedAuction)
    // An auction closed before bidding opened never happened.
    if (auction.state === "active") {
      await announceAuctionResult(ctx, closedAuction)
    }
  }
}

export async function scheduleAuctionActivation(
  ctx: MutationCtx,
  auction: Doc<"sponsorshipAuctions">
): Promise<void> {
  await cancelScheduledFunction(ctx, auction.activationScheduledFunctionId)
  const scheduledFunctionId = await ctx.scheduler.runAt(
    Math.max(auction.startsAt, Date.now()),
    internal.plugins.sponsor.admin.auctions.lifecycle._activateAuction,
    { auctionId: auction._id }
  )
  await ctx.db.patch("sponsorshipAuctions", auction._id, {
    activationScheduledFunctionId: scheduledFunctionId,
    updatedAt: Date.now(),
  })
}

export async function scheduleAuctionClosure(
  ctx: MutationCtx,
  auction: Doc<"sponsorshipAuctions">
): Promise<void> {
  await cancelScheduledFunction(ctx, auction.closureScheduledFunctionId)
  const scheduledFunctionId = await ctx.scheduler.runAt(
    Math.max(auction.endsAt, Date.now()),
    internal.plugins.sponsor.admin.auctions.lifecycle._closeAuction,
    { auctionId: auction._id }
  )
  await ctx.db.patch("sponsorshipAuctions", auction._id, {
    closureScheduledFunctionId: scheduledFunctionId,
    updatedAt: Date.now(),
  })
}

async function runAuctionActivationEffects(
  ctx: MutationCtx,
  auction: Doc<"sponsorshipAuctions">
): Promise<void> {
  await sendAuctionStartedEmails(ctx, auction)
  await syncSponsorshipTaskDueDate(ctx, auction)
  await syncAuctionActiveReminders(ctx, auction, { createMissing: true })
  await scheduleAuctionClosure(ctx, auction)
}

export const _activateAuction = internalMutation({
  args: { auctionId: v.id("sponsorshipAuctions") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const auction = await ctx.db.get("sponsorshipAuctions", args.auctionId)
    if (!auction) return null
    if (auction.state !== "scheduled") return null
    const now = Date.now()
    if (auction.startsAt > now) return null

    await ctx.db.patch("sponsorshipAuctions", auction._id, {
      state: "active",
      updatedAt: now,
    })
    const refreshed = await ctx.db.get("sponsorshipAuctions", auction._id)
    if (!refreshed) return null

    await runAuctionActivationEffects(ctx, refreshed)
    return null
  },
})

export const _closeAuction = internalMutation({
  args: { auctionId: v.id("sponsorshipAuctions") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const auction = await ctx.db.get("sponsorshipAuctions", args.auctionId)
    if (!auction) return null
    if (auction.state !== "active") return null
    const now = Date.now()
    if (auction.endsAt > now) return null

    await closeAuctionInternal(ctx, auction)
    return null
  },
})

export const _fireReminder = internalMutation({
  args: {
    reminderId: v.id("sponsorshipAuctionReminders"),
    scheduledFor: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const reminder = await ctx.db.get(
      "sponsorshipAuctionReminders",
      args.reminderId
    )
    if (!reminder || reminder.sent) return null
    if (
      args.scheduledFor !== undefined &&
      args.scheduledFor !== reminder.scheduledFor
    ) {
      return null
    }
    const now = Date.now()
    if (reminder.scheduledFor > now) return null
    if (!(await isCanonicalAuctionActiveReminder(ctx, reminder))) {
      await markReminderSkipped(ctx, reminder._id)
      return null
    }

    const [reminderAuction, sponsor] = await Promise.all([
      ctx.db.get("sponsorshipAuctions", reminder.auctionId),
      ctx.db.get("sponsors", reminder.sponsorId),
    ])
    if (reminderAuction?.state !== "active" || sponsor?.active !== true) {
      await markReminderSkipped(ctx, reminder._id)
      return null
    }
    if (now >= reminderAuction.endsAt) {
      await markReminderSkipped(ctx, reminder._id)
      return null
    }
    const sponsorIntents = ctx.db
      .query("sponsorshipBidIntents")
      .withIndex("by_auction_and_sponsor", (q) =>
        q
          .eq("auctionId", reminder.auctionId)
          .eq("sponsorId", reminder.sponsorId)
      )
    let hasSponsorValidBid = false
    for await (const intent of sponsorIntents) {
      if (intent.isValid) {
        hasSponsorValidBid = true
        break
      }
    }
    if (
      shouldSkipAuctionActiveReminder({
        auction: reminderAuction,
        sponsorId: sponsor._id,
        hasSponsorValidBid,
      })
    ) {
      await markReminderSkipped(ctx, reminder._id)
      return null
    }
    await sendAuctionActiveReminderEmail(
      ctx,
      reminderAuction,
      sponsor,
      hasSponsorValidBid
    )
    await markReminderSent(ctx, reminder._id)
    return null
  },
})

export const start = mutation({
  args: { auctionId: v.id("sponsorshipAuctions") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const actorId = await requireSponsorPortalAdmin(ctx)
    const auction = await ctx.db.get("sponsorshipAuctions", args.auctionId)
    if (!auction) return null
    if (auction.state === "closed") {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Closed auctions cannot be started.",
      })
    }
    const now = Date.now()
    const targetState = resolveAuctionStartTargetState({
      state: auction.state,
      startsAt: auction.startsAt,
      now,
    })
    if (targetState === "noop") {
      return null
    }

    if (auction.endsAt <= now) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Choose a closing time in the future.",
      })
    }

    const readinessSnapshot = await assertAuctionStartReadiness(ctx, auction)

    await ctx.db.patch("sponsorshipAuctions", auction._id, {
      state: targetState,
      updatedById: actorId,
      updatedAt: now,
      readinessSnapshotJson: JSON.stringify(readinessSnapshot),
    })

    if (targetState === "scheduled") {
      const refreshed = await ctx.db.get("sponsorshipAuctions", auction._id)
      if (refreshed) {
        await sendAuctionScheduledEmails(ctx, refreshed)
        await syncSponsorshipTaskDueDate(ctx, refreshed)
        await scheduleAuctionActivation(ctx, refreshed)
      }
    }
    if (targetState === "active") {
      const refreshed = await ctx.db.get("sponsorshipAuctions", auction._id)
      if (refreshed) {
        await runAuctionActivationEffects(ctx, refreshed)
      }
    }
    await scheduleCompetitionSnapshotRefresh(ctx, auction._id)
    return null
  },
})

export const close = mutation({
  args: { auctionId: v.id("sponsorshipAuctions") },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireSponsorPortalAdmin(ctx)
    const auction = await ctx.db.get("sponsorshipAuctions", args.auctionId)
    if (!auction) return null
    const competition =
      auction.competitionId !== undefined
        ? await ctx.db.get("competitions", auction.competitionId)
        : null
    if (competition) {
      await cacheCompetitionFallbackSnapshot(ctx, { auction, competition })
    }
    await cancelScheduledFunction(ctx, auction.activationScheduledFunctionId)
    await cancelScheduledFunction(ctx, auction.closureScheduledFunctionId)
    await closeAuctionInternal(ctx, auction)
    if (auction.state === "active") {
      // Closed early: follow-up work is due the day after bidding actually
      // stopped, not the day after the planned end.
      await syncSponsorshipTaskDueDate(
        ctx,
        auction,
        Math.min(Date.now(), auction.endsAt)
      )
    } else if (auction.state !== "closed") {
      // Closed before bidding opened: the auction never happened.
      await restoreSponsorshipTaskDueDate(ctx, auction)
    }
    await scheduleCompetitionSnapshotRefresh(ctx, auction._id)
    return null
  },
})

async function repairAuctionSchedules(ctx: MutationCtx): Promise<void> {
  const scheduledAuctions = ctx.db
    .query("sponsorshipAuctions")
    .withIndex("by_state_and_start", (q) => q.eq("state", "scheduled"))
  for await (const auction of scheduledAuctions) {
    const activationIsValid = await isExpectedPendingSchedule(
      ctx,
      auction.activationScheduledFunctionId,
      {
        functionReference:
          internal.plugins.sponsor.admin.auctions.lifecycle._activateAuction,
        scheduledTime: auction.startsAt,
        args: { auctionId: auction._id },
      }
    )
    if (!activationIsValid) {
      await scheduleAuctionActivation(ctx, auction)
    }
  }

  const activeAuctions = ctx.db
    .query("sponsorshipAuctions")
    .withIndex("by_state_and_end", (q) => q.eq("state", "active"))
  for await (const auction of activeAuctions) {
    const closureIsValid = await isExpectedPendingSchedule(
      ctx,
      auction.closureScheduledFunctionId,
      {
        functionReference:
          internal.plugins.sponsor.admin.auctions.lifecycle._closeAuction,
        scheduledTime: auction.endsAt,
        args: { auctionId: auction._id },
      }
    )
    if (!closureIsValid) {
      await scheduleAuctionClosure(ctx, auction)
    }
    await syncAuctionActiveReminders(ctx, auction, {
      createMissing: true,
      preserveValidSchedules: true,
    })
  }
}

export const repairSchedules = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await repairAuctionSchedules(ctx)
    await repairEmailDispatches(ctx)
    return null
  },
})
