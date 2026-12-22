import { convexTest } from "convex-test"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { internal } from "@/convex/_generated/api"
import type { NotificationEvent } from "@/convex/notifications/validators"
import schema from "@/convex/schema"
import { modules } from "@/convex/test.setup"
import {
  insertBlankCompetition,
  insertBlankProject,
  insertCompetitionPhase,
  insertSeedTask,
} from "@/convex/testHelpers"

const channelId = "comp-channel-summary"
const messagesUrl = `https://discord.com/api/v10/channels/${channelId}/messages`

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

async function setup() {
  const t = convexTest(schema, modules)
  const { competitionId, taskId } = await t.run(async (ctx) => {
    const competitionId = await insertBlankCompetition(ctx)
    const phaseId = await insertCompetitionPhase(
      ctx,
      competitionId,
      "Planning",
      "a"
    )
    await ctx.db.patch("competitions", competitionId, { phaseId })
    const taskId = await insertSeedTask(ctx, {
      name: "Late task",
      parent: { type: "phases", id: phaseId },
      order: "a",
      status: "to-do",
    })
    await ctx.db.patch("tasks", taskId, { dueDate: "2026-06-07" })
    await ctx.db.insert("objectLinkedResources", {
      object: { type: "competitions", id: competitionId },
      resourceType: "discordChannel",
      resourceKey: "default",
      data: {
        resourceType: "discordChannel",
        channelId,
        channelName: "spring-open",
        guildId: "guild-1",
      },
    })
    return { competitionId, taskId }
  })

  const summaryEvent = (today: string): NotificationEvent => ({
    kind: "ownerOverdueSummary",
    owner: { type: "competitions", id: competitionId },
    today,
    taskIds: [taskId],
    totalCount: 1,
  })

  const dispatch = (today: string) =>
    t.action(internal.notifications.dispatch.dispatchEvent, {
      event: summaryEvent(today),
    })
  const tracked = () =>
    t.run((ctx) => ctx.db.query("discordOverdueSummaryMessages").take(10))
  const flush = () => t.finishAllScheduledFunctions(() => vi.runAllTimers())
  return { t, competitionId, summaryEvent, dispatch, tracked, flush }
}

test("only replaces the previous channel post after successful delivery", async () => {
  const { t, summaryEvent, dispatch, tracked, flush } = await setup()
  const drafts = await t.query(
    internal.notifications.model.resolveEventDrafts,
    { event: summaryEvent("2026-06-08") }
  )

  expect(drafts.map((draft) => draft.target)).toEqual([
    { kind: "discordChannel", channelId },
  ])
  expect(drafts[0]?.embeds[0]?.fields?.[0]?.name).toContain("Overdue Tasks")
  expect(drafts[0]?.embeds[0]?.fields?.[0]?.value).toContain("Late task")

  const fetchMock = vi.spyOn(globalThis, "fetch")
  await dispatch("2026-06-08")
  const [first] = await tracked()
  expect(first.today).toBe("2026-06-08")

  fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }))
  await dispatch("2026-06-09")
  await flush()
  expect(await tracked()).toEqual([first])

  await dispatch("2026-06-10")
  await flush()
  expect(
    fetchMock.mock.calls.map(([url, init]) => [init?.method, url])
  ).toEqual([
    ["POST", messagesUrl],
    ["POST", messagesUrl],
    ["POST", messagesUrl],
    ["DELETE", `${messagesUrl}/${first.messageId}`],
  ])
  const remaining = await tracked()
  expect(remaining).toMatchObject([{ today: "2026-06-10" }])
  expect(remaining[0].messageId).not.toBe(first.messageId)
})

test("respects Discord's retry_after without needing another summary", async () => {
  const { t, dispatch, tracked } = await setup()
  await dispatch("2026-06-08")
  const [first] = await tracked()
  await dispatch("2026-06-09")
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      Response.json({ retry_after: 12.5 }, { status: 429 })
    )
    .mockResolvedValueOnce(new Response(null, { status: 404 }))

  vi.advanceTimersByTime(1)
  await t.finishInProgressScheduledFunctions()
  expect(await tracked()).toHaveLength(2)
  vi.advanceTimersByTime(12_499)
  expect(fetchMock).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(1)
  await t.finishInProgressScheduledFunctions()
  expect(fetchMock).toHaveBeenCalledTimes(2)
  for (const [url, init] of fetchMock.mock.calls) {
    expect([init?.method, url]).toEqual([
      "DELETE",
      `${messagesUrl}/${first.messageId}`,
    ])
  }
  expect(await tracked()).toMatchObject([{ today: "2026-06-09" }])
})

test("bounds retries for network and server errors and retains failures for the next delivery", async () => {
  const { dispatch, tracked, flush } = await setup()
  await dispatch("2026-06-08")
  await dispatch("2026-06-09")
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValueOnce(new TypeError("Network error"))
    .mockResolvedValue(new Response(null, { status: 503 }))
  await flush()
  expect(fetchMock).toHaveBeenCalledTimes(4)
  expect(await tracked()).toHaveLength(2)
  fetchMock.mockRestore()

  await dispatch("2026-06-10")
  await flush()
  expect(await tracked()).toMatchObject([{ today: "2026-06-10" }])
})

test("pauses the remaining batch on a rate limit and skips permanent errors on retry", async () => {
  const { t, competitionId, dispatch, tracked, flush } = await setup()
  await t.run(async (ctx) => {
    for (const messageId of ["1", "2", "3", "4"]) {
      await ctx.db.insert("discordOverdueSummaryMessages", {
        ownerId: competitionId,
        channelId,
        today: `2026-06-0${messageId}`,
        messageId,
      })
    }
  })
  await dispatch("2026-06-08")
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(
      new Response(null, { status: 429, headers: { "Retry-After": "60" } })
    )
  vi.advanceTimersByTime(1)
  await t.finishInProgressScheduledFunctions()
  vi.advanceTimersByTime(59_999)
  expect(fetchMock).toHaveBeenCalledTimes(3)
  await flush()
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(
    ["4", "3", "2", "2", "1"].map((id) => `${messagesUrl}/${id}`)
  )
  expect(await tracked()).toMatchObject([
    { messageId: "3" },
    { today: "2026-06-08" },
  ])
})

test("keeps the newest date per owner and channel when a delivery arrives late", async () => {
  const { t, competitionId, dispatch, tracked, flush } = await setup()
  const projectId = await t.run((ctx) => insertBlankProject(ctx))
  const record = internal.notifications.due.recordOverdueSummaryMessage
  await t.mutation(record, {
    ownerId: projectId,
    channelId,
    today: "2026-06-08",
    messageId: "project",
  })
  await t.mutation(record, {
    ownerId: competitionId,
    channelId: "other",
    today: "2026-06-08",
    messageId: "other",
  })
  await dispatch("2026-06-10")
  const before = await tracked()
  await dispatch("2026-06-09")
  await flush()
  expect(await tracked()).toEqual(before)
})
