import { convexTest } from "convex-test"
import { expect, test } from "vitest"
import { api } from "@/convex/_generated/api"
import schema from "@/convex/schema"
import { modules } from "@/convex/test.setup"
import {
  insertBlankCompetition,
  insertCompetitionPhase,
  insertSeedTask,
  insertSeedBlocker,
  insertTestUser,
  linkOwnerDiscordChannel,
  withVolunteerTestClient,
} from "@/convex/testHelpers"
import { installFakeConvexTimers } from "@/convex/testing/fakeConvexTimers.testSupport"

installFakeConvexTimers()

const today = "2026-12-19"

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
    assigneeIds: [userId, other, other],
  })
  expect((await mine()).map((row) => row.task._id)).toEqual([root, child])
  await client.mutation(api.tasks.mutations.setTaskAssignees, {
    id: child,
    assigneeIds: [other],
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
        assigneeIds: i === 0 ? [userId] : null,
        parent: { type: "phases", id: i < 30 ? phaseId : unrelated },
        order: String(i),
        status: "to-do",
      })
      if (i >= 30)
        await ctx.db.insert("taskReviewers", {
          taskId,
          phaseId: unrelated,
          reviewer: { type: "users", id: userId },
          approvedAt: null,
          approvedBy: null,
        })
    }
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
  const { current, target, flow, active, earlier, step } = await t.run(
    async (ctx) => {
      const id = await insertBlankCompetition(ctx)
      const previous = await insertCompetitionPhase(ctx, id, "Past", "a")
      const current = await insertCompetitionPhase(ctx, id, "Current", "b")
      const future = await insertCompetitionPhase(ctx, id, "Future", "c")
      await ctx.db.patch("competitions", id, { phaseId: current })
      await ctx.db.patch("phases", previous, { templateKey: "concept" })
      await ctx.db.patch("phases", future, { templateKey: "announced" })
      const earlier = await insertSeedTask(ctx, {
        assigneeIds: [userId],
        parent: { type: "phases", id: previous },
        order: "a",
      })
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
        assigneeIds: [userId],
        parent: { type: "tasks", id: flow },
        order: "a",
      })
      await insertSeedBlocker(ctx, {
        blockedTaskId: active,
        blockingTaskId: flow,
      })
      for (let i = 0; i < 20; i++)
        await insertSeedTask(ctx, { parent, order: "b" + String(i) })
      const target = await insertSeedTask(ctx, {
        assigneeIds: [userId],
        parent,
        order: "c",
      })
      for (let i = 0; i < 20; i++)
        await insertSeedTask(ctx, { parent, order: "d" + String(i) })
      return { current, target, flow, active, earlier, step }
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
    await ctx.db.patch("tasks", step, { status: "done" })
  })
  for (const id of [flow, active])
    await client.mutation(api.tasks.mutations.setTaskAssignees, {
      id,
      assigneeIds: [userId],
    })
  expect((await measure(true)).home).toEqual((await measure(false)).home)
})

test("participant Home and All Tasks read only relevant phases and relationships", async () => {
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
        phaseId: index === 0 ? visible : unrelated,
        reviewer: { type: "users", id: index === 0 ? viewer : other },
        approvedAt: null,
        approvedBy: null,
      })
    }
    return viewer
  })
  const client = t.withIdentity({ subject: viewer })
  await client.run(async (ctx) => {
    expect(await ctx.runQuery(api.tasks.board.listForBoard, {})).toHaveLength(1)
    expect(
      (await ctx.meta.getTransactionMetrics()).documentsRead.used
    ).toBeLessThan(15)
  })
  await client.run(async (ctx) => {
    const home = await ctx.runQuery(api.dashboard.queries.getHome, { today })
    expect(home.actionNeeded).toMatchObject([{ reason: "review" }])
    expect(
      (await ctx.meta.getTransactionMetrics()).documentsRead.used
    ).toBeLessThan(15)
  })
})
