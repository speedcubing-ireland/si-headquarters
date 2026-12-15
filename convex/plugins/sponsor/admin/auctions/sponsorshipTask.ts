import type { Doc } from "@/convex/_generated/dataModel"
import type { MutationCtx } from "@/convex/_generated/server"
import { localDateOf, localDateOffset } from "@/convex/notifications/localTime"
import { findCompetitionTaskByTemplateKey } from "@/convex/tasks/templateTasks"
import { SPONSORSHIP_TASK_TEMPLATE_KEY } from "@/convex/templates/registry"
import { resolveAuctionSubject } from "../../lib/auctionSubject"

/**
 * Due date for the competition's Sponsorship task while it has an auction:
 * the day after bidding ends, in the organisation's timezone.
 */
export function sponsorshipTaskDueDate(auctionEndsAt: number): string {
  return localDateOffset(localDateOf(auctionEndsAt), 1)
}

async function findSponsorshipTask(
  ctx: MutationCtx,
  auction: Doc<"sponsorshipAuctions">
): Promise<Doc<"tasks"> | null> {
  const subject = resolveAuctionSubject(auction)
  if (subject.kind !== "hq_competition") return null
  return await findCompetitionTaskByTemplateKey(
    ctx,
    subject.competitionId,
    SPONSORSHIP_TASK_TEMPLATE_KEY
  )
}

/**
 * Point the competition's Sponsorship task due date at the day after bidding
 * ends (`endedAt`, the auction's scheduled end unless it closed early), so the
 * task is not flagged overdue while the auction is scheduled or running.
 *
 * The first move records the task's previous due date on the auction so
 * {@link restoreSponsorshipTaskDueDate} can undo it. Later calls follow the
 * auction's end only while the task still carries the date the auction set:
 * a due date someone changed by hand is left alone.
 *
 * Only HQ competition auctions have a Sponsorship task; others are ignored.
 */
export async function syncSponsorshipTaskDueDate(
  ctx: MutationCtx,
  auction: Doc<"sponsorshipAuctions">,
  endedAt: number = auction.endsAt
): Promise<void> {
  const task = await findSponsorshipTask(ctx, auction)
  if (task === null) return

  const record = auction.sponsorshipTaskDueDate
  if (record !== undefined && task.dueDate !== record.applied) return

  const dueDate = sponsorshipTaskDueDate(endedAt)
  if (task.dueDate !== dueDate) {
    await ctx.db.patch("tasks", task._id, { dueDate })
  }
  if (record?.applied !== dueDate) {
    await ctx.db.patch("sponsorshipAuctions", auction._id, {
      sponsorshipTaskDueDate: {
        previous: record === undefined ? task.dueDate : record.previous,
        applied: dueDate,
      },
    })
  }
}

/**
 * Undo {@link syncSponsorshipTaskDueDate} for an auction that never opened
 * (removed, or closed before bidding started): put back the task's previous
 * due date, unless it has been changed by hand since the auction set it.
 */
export async function restoreSponsorshipTaskDueDate(
  ctx: MutationCtx,
  auction: Doc<"sponsorshipAuctions">
): Promise<void> {
  const record = auction.sponsorshipTaskDueDate
  if (record === undefined) return

  const task = await findSponsorshipTask(ctx, auction)
  if (task !== null && task.dueDate === record.applied) {
    await ctx.db.patch("tasks", task._id, { dueDate: record.previous })
  }
  await ctx.db.patch("sponsorshipAuctions", auction._id, {
    sponsorshipTaskDueDate: undefined,
  })
}
