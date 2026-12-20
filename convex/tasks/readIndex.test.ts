import { convexTest } from "convex-test"
import { z } from "zod"
import migrations from "@convex-dev/migrations/test"
import { expect, test, vi } from "vitest"
import { api, internal } from "@/convex/_generated/api"
import schema from "@/convex/schema"
import { modules } from "@/convex/test.setup"
import {
  insertBlankCompetition,
  insertCompetitionPhase,
  insertSeedTask,
  insertTestUser,
  linkOwnerDiscordChannel,
  withVolunteerTestClient,
} from "@/convex/testHelpers"
import { reindexTask } from "@/convex/tasks/model"

const today = "2026-12-19"
const migration = internal.tasks.migrations.backfillTaskIndexes
const batchResult = z.object({
  continueCursor: z.string(),
  isDone: z.boolean(),
  processed: z.number(),
})
const firstBatch = { oneBatchOnly: true, cursor: null, dryRun: false }

test("a rolled-back, partial, resumed or repeated backfill preserves board, tree and Home results", async () => {
  const t = convexTest({ schema, modules, transactionLimits: true })
  const { client, userId } = await withVolunteerTestClient(t)
  const { id, phaseId, taskId } = await t.run(async (ctx) => {
    const id = await insertBlankCompetition(ctx)
    const phaseId = await insertCompetitionPhase(ctx, id, "First", "a")
    const otherPhase = await insertCompetitionPhase(ctx, id, "Second", "b")
    await ctx.db.patch("competitions", id, { phaseId })
    const taskId = await insertSeedTask(ctx, {
      parent: { type: "phases", id: phaseId },
      order: "a",
      status: "to-do",
    })
    await ctx.db.patch("tasks", taskId, { assigneeIds: [userId, userId] })
    const labelId = await ctx.db.insert("taskLabels", {
      code: "OPS",
      name: "Operations",
      color: "slate",
    })
    await ctx.db.insert("taskLabelAssignments", { taskId, labelId })
    await ctx.db.insert("taskReviewers", {
      taskId,
      reviewer: { type: "users", id: userId },
      approvedAt: null,
      approvedBy: null,
    })
    await ctx.db.insert("taskReviewOverrides", {
      taskId,
      overriddenBy: userId,
      overriddenAt: 1,
    })
    const other = await insertSeedTask(ctx, {
      parent: { type: "phases", id: otherPhase },
      order: "a",
      status: "to-do",
    })
    const sibling = await insertSeedTask(ctx, {
      parent: { type: "phases", id: phaseId },
      order: "b",
      status: "to-do",
    })
    await ctx.db.insert("taskBlockers", {
      blockedTaskId: taskId,
      blockingTaskId: sibling,
    })
    await ctx.db.insert("taskBlockers", {
      blockedTaskId: taskId,
      blockingTaskId: other,
    })
    await ctx.db.insert("taskBlockers", {
      blockedTaskId: other,
      blockingTaskId: sibling,
    })
    return { id, phaseId, taskId }
  })
  const results = async () => ({
    page: await client.query(api.tasks.queries.getPageRoot, { id: taskId }),
    mine: await client.query(api.tasks.board.listForBoard, {
      assignedToMe: true,
    }),
    phase: await client.query(api.tasks.board.listForBoard, { phaseId }),
    root: await client.query(api.tasks.board.listForBoard, {
      competitionId: id,
    }),
    tree: await client.query(api.tasks.queries.getSubtaskView, {
      owner: { type: "competitions", id },
      today,
    }),
    home: await client.query(api.dashboard.queries.getHome, { today }),
  })
  const before = await results()
  expect(before.mine).toHaveLength(1)
  expect(before.mine[0].openBlockers.length).toBe(2)
  await expect(
    t.mutation(migration, { ...firstBatch, dryRun: true })
  ).rejects.toThrow("DRY RUN")
  expect(await t.query(internal.tasks.migrations.ready, {})).toBe(false)
  const edges = async () =>
    await t.run(async (ctx) => await ctx.db.query("taskAssignees").collect())
  expect(await edges()).toEqual([])
  const batch = batchResult.parse(
    await t.mutation(migration, { ...firstBatch, batchSize: 1 })
  )
  expect(batch.isDone).toBe(false)
  expect(await t.query(internal.tasks.migrations.ready, {})).toBe(false)
  expect(await results()).toEqual(before)
  const last = batchResult.parse(
    await t.mutation(migration, {
      ...firstBatch,
      cursor: batch.continueCursor,
    })
  )
  expect(last.isDone).toBe(true)
  expect(await t.query(internal.tasks.migrations.ready, {})).toBe(true)
  expect(await results()).toEqual(before)
  const indexed = await edges()
  expect(indexed).toHaveLength(1)
  await t.mutation(migration, firstBatch)
  expect(await edges()).toEqual(indexed)
  expect(await results()).toEqual(before)
})

test("task writes maintain both blocker endpoints, descendants and unique assignment rows", async () => {
  const t = convexTest({ schema, modules, transactionLimits: true })
  const { client, userId } = await withVolunteerTestClient(t)
  const { id, first, second, labelId, other } = await t.run(async (ctx) => {
    const id = await insertBlankCompetition(ctx)
    const first = await insertCompetitionPhase(ctx, id, "First", "a")
    const second = await insertCompetitionPhase(ctx, id, "Second", "b")
    const labelId = await ctx.db.insert("taskLabels", {
      code: "OPS",
      name: "Operations",
      color: "slate",
    })
    return {
      id,
      first,
      second,
      labelId,
      other: await insertTestUser(ctx, "Other"),
    }
  })
  const parent = { type: "phases", id: first } as const
  const base = {
    scope: { type: "competitions", id } as const,
    parent,
    description: null,
    owner: null,
    dueDate: null,
    labelIds: [labelId],
    assigneeIds: [userId],
  }
  const root = await client.mutation(api.tasks.mutations.createTask, {
    ...base,
    name: "Parent",
  })
  const child = await client.mutation(api.tasks.mutations.createTask, {
    ...base,
    name: "Child",
    parent: { type: "tasks", id: root },
    assigneeIds: "assignable",
    labelIds: [],
  })
  await client.mutation(api.tasks.mutations.claimTask, { id: child })
  await client.mutation(api.tasks.mutations.setTaskLabels, {
    id: child,
    labelIds: [labelId],
  })
  await client.mutation(api.tasks.reviews.mutations.addReviewer, {
    taskId: child,
    reviewer: { type: "users", id: other },
  })
  await t.run(async (ctx) => {
    await linkOwnerDiscordChannel(ctx, child)
  })
  await client.mutation(api.tasks.reviews.mutations.overrideApproval, {
    taskId: child,
  })
  const fixed = await client.mutation(api.tasks.mutations.createTask, {
    ...base,
    name: "Fixed",
    assigneeIds: null,
    labelIds: [],
  })
  await client.mutation(api.tasks.blockers.mutations.addBlocker, {
    blockedTaskId: child,
    blockingTaskId: fixed,
  })
  await client.mutation(api.tasks.blockers.mutations.addBlocker, {
    blockedTaskId: fixed,
    blockingTaskId: root,
  })
  expect(await t.query(internal.tasks.migrations.ready, {})).toBe(true)
  const mine = async () =>
    await client.query(api.tasks.board.listForBoard, { assignedToMe: true })
  expect((await mine()).map((row) => row.task._id)).toEqual([root, child])
  await client.mutation(api.tasks.mutations.reorderTaskSections, {
    sections: [
      { parent, taskIds: [fixed] },
      { parent: { type: "phases", id: second }, taskIds: [root] },
    ],
  })
  expect((await mine()).map((row) => row.phaseId)).toEqual([second, second])
  await t.run(async (ctx) => {
    for (const table of [
      "taskAssignees",
      "taskLabelAssignments",
      "taskReviewers",
      "taskReviewOverrides",
    ] as const) {
      const rows = await ctx.db.query(table).collect()
      expect(rows.map((row) => row.phaseId)).toEqual(
        table === "taskAssignees" || table === "taskLabelAssignments"
          ? [second, second]
          : [second]
      )
    }
    expect(await ctx.db.query("taskBlockers").collect()).toMatchObject([
      { blockedPhaseId: second, blockingPhaseId: first },
      { blockedPhaseId: first, blockingPhaseId: second },
    ])
  })
  await client.mutation(api.tasks.mutations.reorderTaskSections, {
    sections: [
      { parent, taskIds: [fixed, root] },
      { parent: { type: "phases", id: second }, taskIds: [child] },
      { parent: { type: "tasks", id: root }, taskIds: [] },
    ],
  })
  expect((await mine()).map((row) => row.phaseId)).toEqual([first, second])
  await client.mutation(api.tasks.mutations.setTaskAssignees, {
    id: child,
    assigneeIds: [other, other],
  })
  await client.mutation(api.tasks.mutations.setTaskAssignees, {
    id: root,
    assigneeIds: "assignable",
  })
  expect(await mine()).toEqual([])
  expect(
    await t.run(async (ctx) => await ctx.db.query("taskAssignees").collect())
  ).toMatchObject([{ taskId: child, userId: other, phaseId: second }])
})

test("scoped reads stay independent of unrelated task and review volume and tree reads scale by phase", async () => {
  const t = convexTest({ schema, modules, transactionLimits: true })
  const { client, userId } = await withVolunteerTestClient(t)
  const id = await t.run(async (ctx) => {
    const id = await insertBlankCompetition(ctx)
    const phaseId = await insertCompetitionPhase(ctx, id, "First", "a")
    const unrelated = await insertCompetitionPhase(
      ctx,
      await insertBlankCompetition(ctx),
      "Unrelated",
      "a"
    )
    for (let i = 0; i < 120; i++) {
      const taskId = await insertSeedTask(ctx, {
        parent: { type: "phases", id: i < 30 ? phaseId : unrelated },
        order: String(i),
        status: "to-do",
      })
      if (i === 0)
        await ctx.db.patch("tasks", taskId, { assigneeIds: [userId] })
      if (i >= 30)
        await ctx.db.insert("taskReviewers", {
          taskId,
          reviewer: { type: "users", id: userId },
          approvedAt: null,
          approvedBy: null,
        })
    }
    for (const task of await ctx.db.query("tasks").collect())
      await reindexTask(ctx, task)
    return id
  })
  await client.run(async (ctx) => {
    const rows = await ctx.runQuery(api.tasks.board.listForBoard, {
      assignedToMe: true,
    })
    expect(rows).toHaveLength(1)
    const metrics = await ctx.meta.getTransactionMetrics()
    expect(metrics.documentsRead.used).toBeLessThan(45)
  })
  await client.run(async (ctx) => {
    const tree = await ctx.runQuery(api.tasks.queries.getSubtaskView, {
      owner: { type: "competitions", id },
      today,
    })
    expect(tree.sections[0].rows).toHaveLength(30)
    const metrics = await ctx.meta.getTransactionMetrics()
    expect(metrics.databaseQueries.used).toBeLessThan(25)
  })
})

test("Home skips only dormant future template phases, keeping overdue, flow and blocker context", async () => {
  const t = convexTest({ schema, modules, transactionLimits: true })
  const { client, userId } = await withVolunteerTestClient(t)
  const { current, target, flow, active, earlier } = await t.run(
    async (ctx) => {
      const id = await insertBlankCompetition(ctx)
      const previous = await insertCompetitionPhase(ctx, id, "Past", "a")
      const current = await insertCompetitionPhase(ctx, id, "Current", "b")
      const future = await insertCompetitionPhase(ctx, id, "Future", "c")
      await ctx.db.patch("competitions", id, { phaseId: current })
      await ctx.db.patch("phases", previous, { templateKey: "concept" })
      await ctx.db.patch("phases", future, { templateKey: "announced" })
      const earlier = await insertSeedTask(ctx, {
        parent: { type: "phases", id: previous },
        order: "a",
      })
      await ctx.db.patch("tasks", earlier, { assigneeIds: [userId] })
      const active = await insertSeedTask(ctx, {
        parent: { type: "phases", id: current },
        order: "a",
        status: "to-do",
      })
      const parent = { type: "phases", id: future } as const
      const flow = await insertSeedTask(ctx, {
        parent,
        kind: "flow",
        order: "a",
      })
      const step = await insertSeedTask(ctx, {
        parent: { type: "tasks", id: flow },
        order: "a",
      })
      await ctx.db.patch("tasks", step, { assigneeIds: [userId] })
      await ctx.db.insert("taskBlockers", {
        blockedTaskId: active,
        blockingTaskId: flow,
      })
      for (let i = 0; i < 20; i++)
        await insertSeedTask(ctx, { parent, order: "b" + String(i) })
      const target = await insertSeedTask(ctx, { parent, order: "c" })
      await ctx.db.patch("tasks", target, { assigneeIds: [userId] })
      for (let i = 0; i < 20; i++)
        await insertSeedTask(ctx, { parent, order: "d" + String(i) })
      return { current, target, flow, active, earlier }
    }
  )
  async function measure(templated: boolean) {
    await t.run(async (ctx) => {
      await ctx.db.patch("phases", current, {
        templateKey: templated ? "pre-announcement" : undefined,
      })
    })
    return await client.run(async (ctx) => {
      const home = await ctx.runQuery(api.dashboard.queries.getHome, { today })
      return {
        home,
        reads: (await ctx.meta.getTransactionMetrics()).documentsRead.used,
      }
    })
  }
  const full = await measure(false)
  const fast = await measure(true)
  expect(fast.home).toEqual(full.home)
  expect(fast.reads).toBeLessThan(full.reads - 30)
  expect(fast.home.competitionsWithWork[0]).toMatchObject({
    blockedTaskCount: 1,
    overdueTaskCount: 1,
  })
  expect(fast.home.actionNeeded.map((row) => row.task._id)).toContain(earlier)
  for (const patch of [
    { dueDate: "2026-12-01" },
    {
      dueDate: null,
      statusIntent: { type: "manual", status: "to-do" } as const,
    },
    { statusIntent: { type: "auto" } as const },
  ]) {
    await t.run(async (ctx) => {
      await ctx.db.patch("tasks", target, patch)
    })
    const reference = await measure(false)
    expect((await measure(true)).home).toEqual(reference.home)
    expect(
      [...reference.home.assignedWork, ...reference.home.actionNeeded].map(
        (row) => row.task._id
      )
    ).toContain(target)
  }
  await t.run(async (ctx) => {
    await ctx.db.patch("tasks", target, {
      statusIntent: { type: "manual", status: "backlog" },
    })
    await ctx.db.patch("tasks", flow, { assigneeIds: [userId] })
    await ctx.db.patch("tasks", active, { assigneeIds: [userId] })
    const [step] = await ctx.db
      .query("tasks")
      .withIndex("by_parent_type_and_parent_id_and_order", (q) =>
        q.eq("parent.type", "tasks").eq("parent.id", flow)
      )
      .collect()
    await ctx.db.patch("tasks", step._id, { status: "done" })
  })
  expect((await measure(true)).home).toEqual((await measure(false)).home)
})

test("the migration component schedules all batches and can restart safely", async () => {
  const t = convexTest({ schema, modules, transactionLimits: true })
  migrations.register(t)
  const { userId } = await withVolunteerTestClient(t)
  await t.run(async (ctx) => {
    const phaseId = await insertCompetitionPhase(
      ctx,
      await insertBlankCompetition(ctx),
      "Main",
      "a"
    )
    for (let i = 0; i < 13; i++) {
      const taskId = await insertSeedTask(ctx, {
        parent: { type: "phases", id: phaseId },
        order: String(i),
      })
      await ctx.db.patch("tasks", taskId, { assigneeIds: [userId] })
    }
  })
  vi.useFakeTimers()
  try {
    for (const args of [{}, { reset: true }]) {
      await t.mutation(migration, args)
      await t.finishAllScheduledFunctions(() => vi.runAllTimers())
      expect(await t.query(internal.tasks.migrations.ready, {})).toBe(true)
      expect(
        await t.run(
          async (ctx) => await ctx.db.query("taskAssignees").collect()
        )
      ).toHaveLength(13)
    }
  } finally {
    vi.useRealTimers()
  }
})

test("participant Home and All Tasks read only relevant phases and relationships after backfill", async () => {
  const t = convexTest({ schema, modules, transactionLimits: true })
  const viewer = await t.run(async (ctx) => {
    const viewer = await insertTestUser(ctx, "Reviewer")
    const other = await insertTestUser(ctx, "Other")
    const root = await insertBlankCompetition(ctx)
    const visible = await insertCompetitionPhase(ctx, root, "Visible", "a")
    const unrelated = await insertCompetitionPhase(ctx, root, "Unrelated", "b")
    for (let index = 0; index < 60; index++) {
      const taskId = await insertSeedTask(ctx, {
        parent: { type: "phases", id: index === 0 ? visible : unrelated },
        order: String(index),
        status: "done",
      })
      await ctx.db.insert("taskReviewers", {
        taskId,
        reviewer: { type: "users", id: index === 0 ? viewer : other },
        approvedAt: null,
        approvedBy: null,
      })
    }
    return viewer
  })
  const client = t.withIdentity({ subject: viewer })
  const before = await client.query(api.dashboard.queries.getHome, { today })
  expect(before.actionNeeded).toMatchObject([{ reason: "review" }])
  const board = await client.query(api.tasks.board.listForBoard, {})
  expect(board).toHaveLength(1)
  await t.mutation(migration, { ...firstBatch, batchSize: 60 })
  await client.run(async (ctx) => {
    expect(await ctx.runQuery(api.tasks.board.listForBoard, {})).toEqual(board)
    expect(
      (await ctx.meta.getTransactionMetrics()).documentsRead.used
    ).toBeLessThan(15)
  })
  await client.run(async (ctx) => {
    expect(
      await ctx.runQuery(api.dashboard.queries.getHome, { today })
    ).toEqual(before)
    expect(
      (await ctx.meta.getTransactionMetrics()).documentsRead.used
    ).toBeLessThan(15)
  })
})
