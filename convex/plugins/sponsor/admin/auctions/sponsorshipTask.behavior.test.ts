import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import { api, internal } from "@/convex/_generated/api"
import { insertTestCompetition } from "@/convex/plugins/sponsor/testing/testHelpers"
import {
  insertCompetitionPhase,
  insertSeedTask,
  seedDirectorUser,
} from "@/convex/testHelpers"
import { SPONSORSHIP_TASK_TEMPLATE_KEY } from "@/convex/templates/registry"
import {
  createSponsorAuctionTestHarness,
  type SponsorAuctionTestHarness,
} from "@/convex/plugins/sponsor/testing/auctionTestHarness.testSupport"
import {
  createSponsorTestHarness,
  seedSponsorAuctionAccess,
} from "@/convex/plugins/sponsor/testing/sponsorHarness.testSupport"
import {
  getScheduledNotificationEvents,
  runDueScanToCompletion,
} from "@/convex/notifications/dueScan.testSupport"
import { sponsorshipTaskDueDate } from "./sponsorshipTask"

const NOW = Date.UTC(2026, 9, 1, 12, 0)
// 23:30 UTC on 10 October is 00:30 on 11 October in Dublin (IST, UTC+1).
const ENDS_AT = Date.UTC(2026, 9, 10, 23, 30)

async function seedAuction(
  t: SponsorAuctionTestHarness,
  options: {
    startsAt: number
    subject?: Pick<
      Doc<"sponsorshipAuctions">,
      "subjectKind" | "wcaCompetitionId" | "customOffering"
    >
    sponsorshipTemplateKey?: string
    taskDueDate?: string | null
    /** Move the competition past the Sponsorship task's phase. */
    pastTaskPhase?: boolean
  }
): Promise<{
  managerId: Id<"users">
  auctionId: Id<"sponsorshipAuctions">
  taskId: Id<"tasks">
}> {
  return t.run(async (ctx) => {
    const managerId = await seedDirectorUser(ctx)
    const competitionId = await insertTestCompetition(ctx, {
      name: "Test Comp",
      from: "2026-12-01",
      to: "2026-12-02",
      organisers: [managerId],
      wcaCompetitionId: "TestComp2026",
    })
    const phaseId = await insertCompetitionPhase(
      ctx,
      competitionId,
      "Pre-Announcement",
      "a0",
      "red",
      "pre-announcement"
    )
    const taskId = await insertSeedTask(ctx, {
      name: "Sponsorship",
      parent: { type: "phases", id: phaseId },
      order: "a0",
      status: "to-do",
      templateKey:
        options.sponsorshipTemplateKey ?? SPONSORSHIP_TASK_TEMPLATE_KEY,
    })
    if (options.taskDueDate !== undefined) {
      await ctx.db.patch("tasks", taskId, { dueDate: options.taskDueDate })
    }
    if (options.pastTaskPhase === true) {
      const laterPhaseId = await insertCompetitionPhase(
        ctx,
        competitionId,
        "Announced",
        "a1",
        "green",
        "announced"
      )
      await ctx.db.patch("competitions", competitionId, {
        phaseId: laterPhaseId,
      })
    }
    const auctionId = await ctx.db.insert("sponsorshipAuctions", {
      competitionId,
      ...options.subject,
      framework: "first_sealed",
      state: "draft",
      currency: "EUR",
      startsAt: options.startsAt,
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
    return { managerId, auctionId, taskId }
  })
}

async function getTask(t: SponsorAuctionTestHarness, taskId: Id<"tasks">) {
  return t.run((ctx) => ctx.db.get("tasks", taskId))
}

describe("sponsorship task due date", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  test("is the day after the auction ends in the organisation's timezone", () => {
    expect(sponsorshipTaskDueDate(ENDS_AT)).toBe("2026-10-12")
    expect(sponsorshipTaskDueDate(Date.UTC(2026, 9, 10, 12, 0))).toBe(
      "2026-10-11"
    )
  })

  test("moves when an auction opens immediately", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, auctionId, taskId } = await seedAuction(t, {
      startsAt: NOW - 60_000,
    })

    await t
      .withIdentity({ subject: managerId })
      .mutation(api.plugins.sponsor.admin.auctions.lifecycle.start, {
        auctionId,
      })

    expect((await getTask(t, taskId))?.dueDate).toBe("2026-10-12")
  })

  test("moves as soon as the auction is scheduled", async () => {
    const t = createSponsorAuctionTestHarness()
    const startsAt = NOW + 86_400_000
    const { managerId, auctionId, taskId } = await seedAuction(t, {
      startsAt,
    })

    await t
      .withIdentity({ subject: managerId })
      .mutation(api.plugins.sponsor.admin.auctions.lifecycle.start, {
        auctionId,
      })
    expect((await getTask(t, taskId))?.dueDate).toBe("2026-10-12")

    vi.setSystemTime(startsAt)
    await t.mutation(
      internal.plugins.sponsor.admin.auctions.lifecycle._activateAuction,
      { auctionId }
    )
    expect((await getTask(t, taskId))?.dueDate).toBe("2026-10-12")
  })

  test("follows the end time when a scheduled auction is edited", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, auctionId, taskId } = await seedAuction(t, {
      startsAt: NOW + 86_400_000,
    })
    const manager = t.withIdentity({ subject: managerId })

    await manager.mutation(api.plugins.sponsor.admin.auctions.lifecycle.start, {
      auctionId,
    })
    await manager.mutation(
      api.plugins.sponsor.admin.auctions.management.update,
      { auctionId, endsAt: Date.UTC(2026, 9, 20, 12, 0) }
    )

    expect((await getTask(t, taskId))?.dueDate).toBe("2026-10-21")
  })

  test.each([
    { label: "no due date", taskDueDate: null },
    { label: "a due date", taskDueDate: "2026-09-30" },
  ])(
    "removing a scheduled auction restores $label",
    async ({ taskDueDate }) => {
      const t = createSponsorAuctionTestHarness()
      const { managerId, auctionId, taskId } = await seedAuction(t, {
        startsAt: NOW + 86_400_000,
        taskDueDate,
      })
      const manager = t.withIdentity({ subject: managerId })

      await manager.mutation(
        api.plugins.sponsor.admin.auctions.lifecycle.start,
        { auctionId }
      )
      expect((await getTask(t, taskId))?.dueDate).toBe("2026-10-12")

      await manager.mutation(
        api.plugins.sponsor.admin.auctions.management.removeBeforeOpen,
        { auctionId }
      )
      expect((await getTask(t, taskId))?.dueDate).toBe(taskDueDate)
    }
  )

  test("closing a scheduled auction restores the previous due date", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, auctionId, taskId } = await seedAuction(t, {
      startsAt: NOW + 86_400_000,
      taskDueDate: "2026-09-30",
    })
    const manager = t.withIdentity({ subject: managerId })

    await manager.mutation(api.plugins.sponsor.admin.auctions.lifecycle.start, {
      auctionId,
    })
    await manager.mutation(api.plugins.sponsor.admin.auctions.lifecycle.close, {
      auctionId,
    })

    expect((await getTask(t, taskId))?.dueDate).toBe("2026-09-30")
    const auction = await t.run((ctx) =>
      ctx.db.get("sponsorshipAuctions", auctionId)
    )
    expect(auction?.sponsorshipTaskDueDate).toBeUndefined()
  })

  test("leaves a due date changed by hand alone", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, auctionId, taskId } = await seedAuction(t, {
      startsAt: NOW + 86_400_000,
    })
    const manager = t.withIdentity({ subject: managerId })

    await manager.mutation(api.plugins.sponsor.admin.auctions.lifecycle.start, {
      auctionId,
    })
    await t.run((ctx) =>
      ctx.db.patch("tasks", taskId, { dueDate: "2026-11-01" })
    )

    await manager.mutation(
      api.plugins.sponsor.admin.auctions.management.update,
      { auctionId, endsAt: Date.UTC(2026, 9, 20, 12, 0) }
    )
    expect((await getTask(t, taskId))?.dueDate).toBe("2026-11-01")

    await manager.mutation(
      api.plugins.sponsor.admin.auctions.management.removeBeforeOpen,
      { auctionId }
    )
    expect((await getTask(t, taskId))?.dueDate).toBe("2026-11-01")
  })

  test("closing an active auction early moves the date to the day after the close", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, auctionId, taskId } = await seedAuction(t, {
      startsAt: NOW - 60_000,
    })
    const manager = t.withIdentity({ subject: managerId })

    await manager.mutation(api.plugins.sponsor.admin.auctions.lifecycle.start, {
      auctionId,
    })
    vi.setSystemTime(Date.UTC(2026, 9, 5, 12, 0))
    await manager.mutation(api.plugins.sponsor.admin.auctions.lifecycle.close, {
      auctionId,
    })

    const result = await manager.query(
      api.plugins.sponsor.admin.auctions.management.getManagerView,
      { auctionId }
    )
    expect(result?.auction.endsAt).toBe(Date.UTC(2026, 9, 5, 12, 0))
    expect((await getTask(t, taskId))?.dueDate).toBe("2026-10-06")
  })

  test("an auction that ends on schedule keeps the day after its end", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, auctionId, taskId } = await seedAuction(t, {
      startsAt: NOW - 60_000,
    })

    await t
      .withIdentity({ subject: managerId })
      .mutation(api.plugins.sponsor.admin.auctions.lifecycle.start, {
        auctionId,
      })
    vi.setSystemTime(ENDS_AT)
    await t.mutation(
      internal.plugins.sponsor.admin.auctions.lifecycle._closeAuction,
      { auctionId }
    )

    expect((await getTask(t, taskId))?.dueDate).toBe("2026-10-12")
  })

  test("closing the auction leaves the task status alone", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, auctionId, taskId } = await seedAuction(t, {
      startsAt: NOW - 60_000,
    })
    const manager = t.withIdentity({ subject: managerId })

    await manager.mutation(api.plugins.sponsor.admin.auctions.lifecycle.start, {
      auctionId,
    })
    await manager.mutation(api.plugins.sponsor.admin.auctions.lifecycle.close, {
      auctionId,
    })

    const task = await getTask(t, taskId)
    expect(task?.status).toBe("to-do")
    expect(task?.dueDate).toBe("2026-10-02")
  })

  test("ignores tasks not created from the Sponsorship template task", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, auctionId, taskId } = await seedAuction(t, {
      startsAt: NOW - 60_000,
      sponsorshipTemplateKey: "schedule-made",
    })

    await t
      .withIdentity({ subject: managerId })
      .mutation(api.plugins.sponsor.admin.auctions.lifecycle.start, {
        auctionId,
      })

    expect((await getTask(t, taskId))?.dueDate).toBeNull()
  })

  test("custom auctions do not touch competition tasks", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, auctionId, taskId } = await seedAuction(t, {
      startsAt: NOW - 60_000,
      subject: {
        subjectKind: "custom",
        customOffering: { name: "Banner", descriptionMarkdown: "" },
      },
    })

    await t
      .withIdentity({ subject: managerId })
      .mutation(api.plugins.sponsor.admin.auctions.lifecycle.start, {
        auctionId,
      })

    expect((await getTask(t, taskId))?.dueDate).toBeNull()
  })

  test("an anti-sniping extension past midnight moves the date", async () => {
    // 23:58 on 10 October in Dublin; a 5 minute extension crosses midnight.
    vi.setSystemTime(Date.UTC(2026, 9, 10, 22, 58))
    const t = createSponsorTestHarness()
    const { auctionId, sessionToken, competitionId } =
      await seedSponsorAuctionAccess(t, { auctionState: "active" })
    const taskId = await t.run(async (ctx) => {
      const phaseId = await insertCompetitionPhase(
        ctx,
        competitionId,
        "Pre-Announcement",
        "a0"
      )
      const id = await insertSeedTask(ctx, {
        name: "Sponsorship",
        parent: { type: "phases", id: phaseId },
        order: "a0",
        status: "to-do",
        templateKey: SPONSORSHIP_TASK_TEMPLATE_KEY,
      })
      await ctx.db.patch("tasks", id, { dueDate: "2026-10-11" })
      await ctx.db.patch("sponsorshipAuctions", auctionId, {
        framework: "ebay_proxy",
        endsAt: Date.UTC(2026, 9, 10, 22, 59),
        sponsorshipTaskDueDate: { previous: null, applied: "2026-10-11" },
      })
      return id
    })

    const result = await t.mutation(
      api.plugins.sponsor.portal.auctions.placeBid,
      {
        sessionToken,
        auctionId,
        amountCents: 1_000,
      }
    )

    expect(result.extendedEndsAt).toBe(Date.UTC(2026, 9, 10, 23, 4))
    expect(await t.run((ctx) => ctx.db.get("tasks", taskId))).toMatchObject({
      dueDate: "2026-10-12",
    })
  })
})

describe("overdue scan with a scheduled sponsorship auction", () => {
  // 08:30 in Dublin on the test's "today", inside the daily scan window.
  const SCAN_AT = Date.UTC(2026, 9, 1, 7, 30)

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  async function overdueTaskIds(t: SponsorAuctionTestHarness) {
    await runDueScanToCompletion(t, SCAN_AT)
    return (await getScheduledNotificationEvents(t)).flatMap((event) =>
      event.kind === "taskOverdue" ? [event.taskId] : []
    )
  }

  test("flags the Sponsorship task once its phase is past", async () => {
    const t = createSponsorAuctionTestHarness()
    const { taskId } = await seedAuction(t, {
      startsAt: NOW + 86_400_000,
      pastTaskPhase: true,
    })

    expect(await overdueTaskIds(t)).toContain(taskId)
  })

  test("does not flag it while its auction is scheduled", async () => {
    const t = createSponsorAuctionTestHarness()
    const { managerId, auctionId, taskId } = await seedAuction(t, {
      startsAt: NOW + 86_400_000,
      pastTaskPhase: true,
    })
    await t
      .withIdentity({ subject: managerId })
      .mutation(api.plugins.sponsor.admin.auctions.lifecycle.start, {
        auctionId,
      })

    expect(await overdueTaskIds(t)).not.toContain(taskId)
  })
})
