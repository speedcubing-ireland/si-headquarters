/// <reference types="vite/client" />

import { convexTest, type TestConvex } from "convex-test"
import { describe, expect, test, vi } from "vitest"
import { api, internal } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import type { MutationCtx } from "@/convex/_generated/server"
import {
  CATCH_UP_MESSAGE_LIMIT,
  layoutCatchUp,
  type CatchUpItem,
} from "@/convex/notifications/catchUpFormat"
import { CATCH_UP_MAX_FAILURES } from "@/convex/notifications/catchUp"
import {
  getScheduledNotificationEvents,
  runDueScanToCompletion,
} from "@/convex/notifications/dueScan.testSupport"
import type { NotificationEvent } from "@/convex/notifications/validators"
import schema from "@/convex/schema"
import { modules } from "@/convex/test.setup"
import {
  ensureVolunteerMembership,
  insertBlankCompetition,
  insertCompetitionPhase,
  insertSeedTask,
} from "@/convex/testHelpers"
import { installFakeConvexTimers } from "@/convex/testing/fakeConvexTimers.testSupport"

installFakeConvexTimers({ fakeDate: true })

type Harness = TestConvex<typeof schema>

const DURING = Date.UTC(2026, 11, 28, 12)
const FIRST_MORNING = Date.UTC(2027, 0, 4, 8)
const CHANNEL = "competition-channel"

async function setPause(
  t: Harness,
  dates: { startDate: string; endDate: string } | null = {
    startDate: "2026-12-24",
    endDate: "2027-01-03",
  }
) {
  await t.run(async (ctx) => {
    for (const row of await ctx.db.query("appSettings").take(10)) {
      await ctx.db.delete("appSettings", row._id)
    }
    if (dates !== null) {
      await ctx.db.insert("appSettings", {
        key: "discordPause",
        ...dates,
        updatedAt: 0,
      })
    }
  })
}

async function insertPerson(ctx: MutationCtx, name: string) {
  const userId = await ctx.db.insert("users", {
    name,
    discordUserId: `discord-${name}`,
    discordDisplayName: name,
  })
  await ensureVolunteerMembership(ctx, userId)
  return userId
}

async function setup(nowMs = DURING) {
  vi.setSystemTime(nowMs)
  const t = convexTest(schema, modules)
  const seeded = await t.run(async (ctx) => {
    const competitionId = await insertBlankCompetition(ctx)
    const phaseId = await insertCompetitionPhase(
      ctx,
      competitionId,
      "Planning",
      "a"
    )
    await ctx.db.patch("competitions", competitionId, { phaseId })
    await ctx.db.insert("objectLinkedResources", {
      object: { type: "competitions", id: competitionId },
      resourceType: "discordChannel",
      resourceKey: "default",
      data: {
        resourceType: "discordChannel",
        channelId: CHANNEL,
        channelName: "spring-open",
        guildId: "guild-1",
      },
    })
    const ann = await insertPerson(ctx, "ann")
    const bob = await insertPerson(ctx, "bob")
    const taskId = await insertSeedTask(ctx, {
      name: "Book venue",
      parent: { type: "phases", id: phaseId },
      order: "a",
      status: "to-do",
    })
    await ctx.db.patch("tasks", taskId, { assigneeIds: [ann] })
    return { competitionId, phaseId, ann, bob, taskId }
  })
  await setPause(t)
  return { t, ...seeded }
}

const assigned = (
  taskId: Id<"tasks">,
  actorId: Id<"users">,
  to: Id<"users">
): NotificationEvent => ({
  kind: "taskAssigned",
  taskId,
  actorId,
  previousAssigneeIds: null,
  nextAssigneeIds: [to],
})

const dispatch = (t: Harness, event: NotificationEvent) =>
  t.action(internal.notifications.dispatch.dispatchEvent, { event })
const held = (t: Harness) =>
  t.run((ctx) => ctx.db.query("heldDiscordMessages").take(1000))
const flush = (t: Harness) =>
  t.finishAllScheduledFunctions(() => vi.runAllTimers())

async function runCatchUps(t: Harness) {
  await t.mutation(internal.notifications.catchUp.queueCatchUps, {})
  await flush(t)
}

interface SentMessage {
  content?: string
  embeds: { title: string; description?: string }[]
}

/** The message bodies posted to Discord, leaving out opening DMs. */
function spyOnDiscord() {
  const fetchSpy = vi.spyOn(globalThis, "fetch")
  fetchSpy.mockClear()
  return {
    fetchSpy,
    posts: () =>
      fetchSpy.mock.calls
        .filter(([url]) => (url as string).endsWith("/messages"))
        .map(([, init]) => JSON.parse(init?.body as string) as SentMessage),
  }
}

describe("holding messages", () => {
  test.each([
    ["before the first day", Date.UTC(2026, 11, 23, 23, 59), 0],
    ["from midnight on the first day", Date.UTC(2026, 11, 24), 1],
    ["until the end of the last day", Date.UTC(2027, 0, 3, 23, 59), 1],
    ["not from midnight after it", Date.UTC(2027, 0, 4), 0],
  ])("%s", async (_name, nowMs, heldCount) => {
    const { t, taskId, ann, bob } = await setup(nowMs)
    const { posts } = spyOnDiscord()

    await dispatch(t, assigned(taskId, bob, ann))

    expect(await held(t)).toHaveLength(heldCount)
    expect(posts()).toHaveLength(1 - heldCount)
  })

  test("uses local midnight during summer time", async () => {
    const { t, taskId, ann, bob } = await setup(Date.UTC(2026, 6, 9, 23))
    await setPause(t, { startDate: "2026-07-10", endDate: "2026-07-11" })
    await dispatch(t, assigned(taskId, bob, ann))
    expect(await held(t)).toHaveLength(1)
  })

  test("keeps every recipient a message would have reached", async () => {
    const { t, competitionId, phaseId, taskId, ann, bob } = await setup()
    const { updateId, claimableId } = await t.run(async (ctx) => {
      await ctx.db.insert("subscriptions", {
        userId: bob,
        object: { type: "competitions", id: competitionId },
      })
      await ctx.db.insert("taskReviewers", {
        phaseId,
        taskId,
        reviewer: { type: "users", id: bob },
        approvedAt: null,
        approvedBy: null,
      })
      const claimableId = await insertSeedTask(ctx, {
        name: "Bring timers",
        parent: { type: "phases", id: phaseId },
        order: "b",
        status: "to-do",
      })
      await ctx.db.patch("tasks", claimableId, {
        assigneeIds: "assignable",
        owner: { type: "users", id: ann },
      })
      const updateId = await ctx.db.insert("objectUpdates", {
        object: { type: "competitions", id: competitionId },
        authorId: ann,
        body: "Venue confirmed",
        editedAt: Date.now(),
      })
      return { updateId, claimableId }
    })
    const object = { type: "competitions", id: competitionId } as const
    const events: NotificationEvent[] = [
      assigned(taskId, bob, ann),
      {
        kind: "taskStatusChanged",
        taskId,
        actorId: bob,
        previousStatus: "to-do",
        nextStatus: "in-progress",
      },
      { kind: "taskAwaitingReview", taskId, actorId: ann },
      { kind: "taskApprovalOverridden", taskId, actorId: ann },
      {
        kind: "taskReviewersChanged",
        taskId,
        actorId: null,
        change: "added",
        reviewer: { type: "users", id: bob },
      },
      { kind: "assignableTaskReady", taskId: claimableId, actorId: null },
      { kind: "taskUnblocked", taskId, actorId: null },
      { kind: "taskDueSoon", taskId, dueDate: "2026-12-29" },
      { kind: "taskNudge", taskId, actorId: bob, recipientIds: [ann] },
      {
        kind: "phaseChanged",
        object,
        actorId: ann,
        previousPhaseId: null,
        nextPhaseId: phaseId,
      },
      { kind: "competitionCancelled", competitionId, cancelled: true },
      {
        kind: "wcaLinkBroken",
        competitionId,
        wcaCompetitionId: "Old2026",
        renameCandidate: null,
        mayBeHidden: false,
      },
      { kind: "updatePublished", object, updateId, actorId: ann },
      { kind: "sponsorSet", competitionId, actorId: ann, sponsorName: "Cubes" },
      {
        kind: "sponsorshipAuctionClosed",
        competitionId,
        sponsorName: "KewbzIE",
      },
      {
        kind: "commentAdded",
        target: { type: "tasks", id: taskId },
        actorId: bob,
        body: "Any news?",
        mentionedUserIds: [ann],
      },
    ]

    for (const event of events) {
      const drafts = await t.query(
        internal.notifications.model.resolveEventDrafts,
        { event }
      )
      expect(drafts.length, event.kind).toBeGreaterThan(0)
      const alreadyHeld = (await held(t)).length
      await dispatch(t, event)
      const rows = (await held(t)).slice(alreadyHeld)
      expect(
        rows.map((row) => row.target),
        event.kind
      ).toEqual(drafts.map((draft) => draft.target))
    }
  })
})

describe("plain-text messages", () => {
  const closed = (competitionId: Id<"competitions">): NotificationEvent => ({
    kind: "sponsorshipAuctionClosed",
    competitionId,
    sponsorName: "KewbzIE",
  })

  test("are sent as content without embeds", async () => {
    const { t, competitionId } = await setup(FIRST_MORNING)
    const { posts } = spyOnDiscord()

    await dispatch(t, closed(competitionId))

    expect(posts()).toEqual([
      expect.objectContaining({ content: "KewbzIE sponsor", embeds: [] }),
    ])
  })

  test("keep their wording in the catch-up", async () => {
    const { t, competitionId } = await setup()
    await dispatch(t, closed(competitionId))

    vi.setSystemTime(FIRST_MORNING)
    const { posts } = spyOnDiscord()
    await runCatchUps(t)

    expect(posts()).toHaveLength(1)
    const description = posts()[0].embeds[0].description
    expect(description).toContain("Sponsorship: KewbzIE sponsor")
    expect(description).toContain(`/competitions/${competitionId}`)
  })
})

describe("due scan", () => {
  test("holds due-soon tasks and leaves overdue ones to the first morning back", async () => {
    const { t, phaseId, ann, taskId } = await setup()
    await t.run(async (ctx) => {
      await ctx.db.patch("tasks", taskId, { dueDate: "2026-12-20" })
      const dueFirstDayBack = await insertSeedTask(ctx, {
        name: "Order medals",
        parent: { type: "phases", id: phaseId },
        order: "b",
        status: "to-do",
      })
      await ctx.db.patch("tasks", dueFirstDayBack, {
        assigneeIds: [ann],
        dueDate: "2027-01-04",
      })
    })

    vi.setSystemTime(Date.UTC(2027, 0, 3, 8))
    await runDueScanToCompletion(t, Date.now())
    expect(
      (await getScheduledNotificationEvents(t)).map((event) => event.kind)
    ).toEqual(["taskDueSoon"])

    vi.setSystemTime(FIRST_MORNING)
    await runDueScanToCompletion(t, Date.now())
    expect(
      (await getScheduledNotificationEvents(t)).map((event) => event.kind)
    ).toEqual(["taskDueSoon", "taskOverdue", "ownerOverdueSummary"])
  })
})

describe("catch-up", () => {
  test("sends each target one message with everything held, then forgets it", async () => {
    const { t, taskId, competitionId, ann, bob } = await setup()
    await dispatch(t, assigned(taskId, bob, ann))
    await dispatch(t, {
      kind: "commentAdded",
      target: { type: "tasks", id: taskId },
      actorId: bob,
      body: "Is it booked?",
      mentionedUserIds: [],
    })
    await dispatch(t, {
      kind: "sponsorSet",
      competitionId,
      actorId: bob,
      sponsorName: "Cubes",
    })

    vi.setSystemTime(FIRST_MORNING)
    const { posts, fetchSpy } = spyOnDiscord()
    await runCatchUps(t)

    const messages = posts().map(({ embeds }) => embeds[0])
    expect(messages).toHaveLength(2)
    expect(messages[0].title).toBe(
      "While Discord was paused (24 Dec 2026 to 3 Jan 2027)"
    )
    expect(messages[0].description).toContain("Cubes")
    expect(messages[1].description).toContain("Needs your attention")
    expect(messages[1].description).toContain("Task Assigned")
    expect(messages[1].description).toContain("Is it booked?")
    expect(messages[1].description?.match(/\[Book venue\]/g)).toHaveLength(1)
    expect(await held(t)).toEqual([])

    fetchSpy.mockClear()
    await runCatchUps(t)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  test("marks tasks finished or deleted since rather than dropping them", async () => {
    const { t, taskId, ann, bob } = await setup()
    await dispatch(t, assigned(taskId, bob, ann))
    await t.run((ctx) => ctx.db.patch("tasks", taskId, { status: "done" }))
    vi.setSystemTime(FIRST_MORNING)
    const { posts } = spyOnDiscord()
    await runCatchUps(t)
    const text = posts()[0].embeds[0].description
    expect(text).toContain("now done")
    expect(text).not.toContain("Needs your attention")
  })

  test.each([
    ["during the pause", Date.UTC(2027, 0, 3, 12)],
    ["before the first morning", Date.UTC(2027, 0, 4, 7, 59)],
    ["in the evening", Date.UTC(2027, 0, 4, 20)],
  ])("does not send %s", async (_name, nowMs) => {
    const { t, taskId, ann, bob } = await setup()
    await dispatch(t, assigned(taskId, bob, ann))
    vi.setSystemTime(nowMs)
    const { fetchSpy } = spyOnDiscord()
    await runCatchUps(t)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(await held(t)).toHaveLength(1)
  })

  test("goes out the same day when the pause is ended early", async () => {
    const { t, taskId, ann, bob } = await setup()
    await dispatch(t, assigned(taskId, bob, ann))
    await setPause(t, null)
    const { posts } = spyOnDiscord()
    await runCatchUps(t)
    expect(posts()[0].embeds[0].title).toBe("While Discord was paused")
  })

  test("stops if a new pause starts before it is sent", async () => {
    const { t, taskId, ann, bob } = await setup()
    await dispatch(t, assigned(taskId, bob, ann))
    vi.setSystemTime(FIRST_MORNING)
    await t.mutation(internal.notifications.catchUp.queueCatchUps, {})
    await setPause(t, { startDate: "2027-01-04", endDate: "2027-01-05" })
    const { fetchSpy } = spyOnDiscord()
    await flush(t)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(await held(t)).toHaveLength(1)
  })

  test("keeps what Discord did not accept and resends only that", async () => {
    const { t, taskId, ann, bob } = await setup()
    for (let index = 0; index < 40; index += 1) {
      await dispatch(t, {
        kind: "commentAdded",
        target: { type: "tasks", id: taskId },
        actorId: bob,
        body: `Comment ${String(index)}. ${"x".repeat(180)}`,
        mentionedUserIds: [ann],
      })
    }
    vi.setSystemTime(FIRST_MORNING)
    const { fetchSpy, posts } = spyOnDiscord()
    fetchSpy
      .mockResolvedValueOnce(Response.json({ id: "dm" }))
      .mockResolvedValueOnce(Response.json({ id: "first" }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
    await runCatchUps(t)
    const [accepted] = posts()
    const remaining = await held(t)
    expect(remaining.length).toBeGreaterThan(0)
    expect(remaining.length).toBeLessThan(40)

    fetchSpy.mockClear()
    await runCatchUps(t)
    const delivered = [accepted, ...posts()]
      .map(({ embeds }) => embeds[0].description)
      .join("\n")
    for (let index = 0; index < 40; index += 1) {
      expect(delivered.split(`Comment ${String(index)}. `)).toHaveLength(2)
    }
    expect(await held(t)).toEqual([])
  })

  test("waits out a rate limit without waiting for the next hour", async () => {
    const { t, taskId, ann, bob } = await setup()
    await dispatch(t, assigned(taskId, bob, ann))
    vi.setSystemTime(FIRST_MORNING)
    const { fetchSpy } = spyOnDiscord()
    fetchSpy.mockResolvedValueOnce(
      Response.json({ retry_after: 30 }, { status: 429 })
    )
    await runCatchUps(t)
    expect(await held(t)).toEqual([])
    expect(Date.now()).toBeGreaterThanOrEqual(FIRST_MORNING + 30_000)
    expect(Date.now()).toBeLessThan(FIRST_MORNING + 5 * 60_000)
  })

  test("gives up on a target after too many failed tries", async () => {
    const { t, taskId, ann, bob } = await setup()
    await dispatch(t, assigned(taskId, bob, ann))
    vi.setSystemTime(FIRST_MORNING)
    const { fetchSpy } = spyOnDiscord()
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 403 }))
    await runCatchUps(t)
    const [row] = await held(t)
    expect(row.failedAttempts).toBe(1)

    await t.run((ctx) =>
      ctx.db.patch("heldDiscordMessages", row._id, {
        failedAttempts: CATCH_UP_MAX_FAILURES,
      })
    )
    fetchSpy.mockClear()
    await runCatchUps(t)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(await held(t)).toEqual([])
  })

  test("tries again after a long pause that followed a failure", async () => {
    const { t, taskId, ann, bob } = await setup()
    await dispatch(t, assigned(taskId, bob, ann))
    vi.setSystemTime(FIRST_MORNING)
    const { fetchSpy, posts } = spyOnDiscord()
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 503 }))
    await runCatchUps(t)
    expect(await held(t)).toHaveLength(1)

    await setPause(t, { startDate: "2027-01-04", endDate: "2027-01-17" })
    vi.setSystemTime(Date.UTC(2027, 0, 18, 8))
    fetchSpy.mockClear()
    await runCatchUps(t)
    expect(posts()).toHaveLength(1)
    expect(await held(t)).toEqual([])
  })
})

describe("catch-up layout", () => {
  const item = (index: number): CatchUpItem & { index: number } => ({
    index,
    label: "New comment",
    subject: `Task ${String(index % 7)}`,
    detail: "y".repeat(1500),
    url: `https://hq.example.com/tasks/${String(index % 7)}`,
    needsAttention: index % 2 === 0,
    occurredAt: 0,
    rootName: "Spring Open",
    dueDate: null,
    taskState: "open",
  })

  test("fits every item into messages Discord accepts", () => {
    const items = Array.from({ length: 50 }, (_, index) => item(index))
    const messages = layoutCatchUp(items)
    for (const { description } of messages) {
      expect(description.length).toBeLessThanOrEqual(CATCH_UP_MESSAGE_LIMIT)
    }
    expect(
      messages
        .flatMap((message) => message.items.map(({ index }) => index))
        .sort((a, b) => a - b)
    ).toEqual(items.map(({ index }) => index))
  })
})

describe("reminders and nudges", () => {
  async function insertReminder(
    t: Harness,
    ann: Id<"users">,
    taskId: Id<"tasks">
  ) {
    return await t
      .withIdentity({ subject: ann })
      .mutation(api.notifications.reminders.createForTask, {
        taskId,
        remindAt: Date.now() + 60 * 60_000,
        message: "Chase the venue",
      })
  }

  const reminderOf = (t: Harness, id: Id<"taskReminders">) =>
    t.run((ctx) => ctx.db.get("taskReminders", id))

  async function runUntil(t: Harness, nowMs: number) {
    while (Date.now() < nowMs) {
      vi.advanceTimersByTime(Math.min(60 * 60_000, nowMs - Date.now()))
      await t.finishInProgressScheduledFunctions()
    }
    vi.advanceTimersByTime(0)
    await t.finishInProgressScheduledFunctions()
  }

  test("a reminder due in the pause arrives on the first morning after it", async () => {
    const { t, ann, taskId } = await setup()
    const reminderId = await insertReminder(t, ann, taskId)
    const { posts } = spyOnDiscord()

    await runUntil(t, FIRST_MORNING - 60_000)
    expect(posts()).toEqual([])
    expect(await reminderOf(t, reminderId)).toMatchObject({
      sentAt: null,
      failedAt: null,
    })

    await runUntil(t, FIRST_MORNING + 1000)
    expect(posts()[0].embeds[0].title).toBe("Reminder: Book venue")
    expect((await reminderOf(t, reminderId))?.sentAt).not.toBeNull()
  })

  test("a delayed reminder follows the next morning after an early end", async () => {
    const { t, ann, taskId } = await setup()
    const reminderId = await insertReminder(t, ann, taskId)
    await runUntil(t, DURING + 2 * 60 * 60_000)
    await setPause(t, null)
    await runUntil(t, Date.UTC(2026, 11, 29, 8, 0, 1))
    expect((await reminderOf(t, reminderId))?.sentAt).not.toBeNull()
  })

  test("a delayed reminder can still be cancelled", async () => {
    const { t, ann, taskId } = await setup()
    const reminderId = await insertReminder(t, ann, taskId)
    await runUntil(t, DURING + 2 * 60 * 60_000)
    await t
      .withIdentity({ subject: ann })
      .mutation(api.notifications.reminders.cancel, { reminderId })
    const { posts } = spyOnDiscord()
    await runUntil(t, FIRST_MORNING + 1000)
    expect(posts()).toEqual([])
  })

  test("a nudge is held and says so", async () => {
    const { t, bob, taskId } = await setup()
    const result = await t
      .withIdentity({ subject: bob })
      .mutation(api.notifications.nudge.nudgeTask, { taskId })
    expect(result).toEqual({ heldByPause: true })
    await flush(t)
    expect(await held(t)).toMatchObject([
      { label: "Nudge", needsAttention: true },
    ])
  })
})
