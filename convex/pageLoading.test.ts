import { generateNKeysBetween } from "fractional-indexing"
import type { QueryCtx } from "@/convex/_generated/server"
import { convexTest } from "convex-test"
import { expect, test } from "vitest"
import { api, internal } from "@/convex/_generated/api"
import { dicebearInitialsUrl } from "@/convex/users/avatar"
import {
  NON_APPLICATION_TEAM_NAME_SET,
  TEAM_NAMES,
} from "@/convex/permissions/shared"
import schema from "@/convex/schema"
import { modules } from "@/convex/test.setup"
import {
  addUserToTeam,
  insertBlankCompetition,
  insertBlankProject,
  insertProjectPhase,
  insertCompetitionPhase,
  insertSeedTask,
  insertTestUser,
  seedVolunteerTestUser,
  withVolunteerTestClient,
} from "@/convex/testHelpers"

const today = "2026-12-19"

test("session reads memberships once and exposes only the viewer's navigation and profile", async () => {
  const t = convexTest(schema, modules)
  const teams = Object.values(TEAM_NAMES)
  const userId = await t.run(async (ctx) => {
    const id = await ctx.db.insert("users", {
      name: "Viewer",
      email: "viewer@example.com",
      disabled: false,
    })
    for (const team of teams) await addUserToTeam(ctx, id, team)
    return id
  })
  const viewer = t.withIdentity({ subject: userId })
  const { session, reads } = await viewer.run(async (ctx) => {
    const result = await ctx.runQuery(api.users.queries.currentSession, {})
    const metrics = await ctx.meta.getTransactionMetrics()
    return { session: result, reads: metrics.documentsRead.used }
  })
  expect(reads).toBeLessThanOrEqual(1 + 2 * teams.length)
  expect(session?.permissions).toContainEqual({
    action: "manage",
    subject: "all",
  })
  expect({
    user: session?.user,
    teams: session?.teams.map((team) => team.name),
  }).toEqual({
    user: {
      _id: userId,
      name: "Viewer",
      email: "viewer@example.com",
      image: dicebearInitialsUrl("Viewer"),
    },
    teams: teams
      .filter((name) => !NON_APPLICATION_TEAM_NAME_SET.has(name))
      .sort((a, b) => a.localeCompare(b)),
  })
  await t.run(async (ctx) => ctx.db.patch("users", userId, { disabled: true }))
  expect(await viewer.query(api.users.queries.currentSession, {})).toBeNull()
  expect(await t.query(api.users.queries.currentSession, {})).toBeNull()
})

test("task page shares flow and review context but isolates watch state and reminders", async () => {
  const t = convexTest(schema, modules)
  const { client, userId } = await withVolunteerTestClient(t)
  const { id, otherId, outsiderId } = await t.run(async (ctx) => {
    const otherId = await seedVolunteerTestUser(ctx, "Other")
    const outsiderId = await insertTestUser(ctx, "Outsider")
    const phaseId = await insertCompetitionPhase(
      ctx,
      await insertBlankCompetition(ctx),
      "Plan",
      "a"
    )
    const flowId = await insertSeedTask(ctx, {
      parent: { type: "phases", id: phaseId },
      order: "a",
      kind: "flow",
    })
    const parent = { type: "tasks", id: flowId } as const
    await insertSeedTask(ctx, { parent, order: "a", status: "to-do" })
    const id = await insertSeedTask(ctx, {
      parent,
      order: "b",
      status: "to-do",
    })
    await ctx.db.insert("taskReviewers", {
      taskId: id,
      reviewer: { type: "users", id: otherId },
      approvedAt: null,
      approvedBy: null,
    })
    const labelId = await ctx.db.insert("taskLabels", {
      code: "OPS",
      name: "Operations",
      color: "slate",
    })
    await ctx.db.insert("taskLabelAssignments", { taskId: id, labelId })
    await ctx.db.insert("subscriptions", {
      userId,
      object: { type: "tasks", id },
    })
    await ctx.db.insert("taskReminders", {
      userId,
      taskId: id,
      remindAt: Date.now() + 3600000,
      message: "Only for me",
      sentAt: null,
      cancelledAt: null,
      scheduledFunctionId: null,
      failedAt: null,
      lastError: null,
    })
    return { id, otherId, outsiderId }
  })
  const page = await client.query(api.tasks.queries.getPageRoot, { id })
  expect(page).toMatchObject({
    task: { _id: id, kind: "standard" },
    parent: { type: "tasks", kind: "flow" },
    statusView: { effectiveStatus: "backlog", isManuallyEditable: false },
    reviewDetails: {
      reviewers: [
        {
          reviewer: { type: "users", id: otherId },
          name: "Other",
          approved: false,
        },
      ],
      override: null,
    },
    reminders: [{ message: "Only for me" }],
    isWatching: true,
  })
  expect(page.labels.map((label) => label.code)).toEqual(["OPS"])
  const other = t.withIdentity({ subject: otherId })
  expect(
    await other.query(api.tasks.queries.getPageRoot, { id })
  ).toMatchObject({ reminders: [], isWatching: false })
  const outsider = t.withIdentity({ subject: outsiderId })
  await expect(
    outsider.query(api.tasks.queries.getPageRoot, { id })
  ).rejects.toThrow("access")
  await expect(
    outsider.query(api.tasks.queries.getRelatedWork, { id, today })
  ).rejects.toThrow("access")
})

test.each(["flow", "standard"] as const)(
  "related work preserves %s children and dependency details",
  async (kind) => {
    const t = convexTest(schema, modules)
    const { client } = await withVolunteerTestClient(t)
    const id = await t.run(async (ctx) => {
      const phaseId = await insertCompetitionPhase(
        ctx,
        await insertBlankCompetition(ctx),
        "Plan",
        "a"
      )
      const parent = { type: "phases", id: phaseId } as const
      const id = await insertSeedTask(ctx, { parent, kind, order: "a" })
      const blockingTaskId = await insertSeedTask(ctx, {
        parent,
        order: "b",
        status: "to-do",
      })
      await ctx.db.insert("taskBlockers", { blockingTaskId, blockedTaskId: id })
      await insertSeedTask(ctx, {
        parent: { type: "tasks", id },
        order: "a",
        status: "to-do",
      })
      return id
    })
    const related = await client.query(api.tasks.queries.getRelatedWork, {
      id,
      today,
    })
    expect(related.blockers).toMatchObject({
      blockingMe: [{ task: { effectiveStatus: "to-do" } }],
      blockedByMe: [],
    })
    expect(related.children.kind).toEqual(kind)
    if (related.children.kind === "flow") {
      expect(related.children.view.steps).toHaveLength(1)
      expect(related.children.view.parent.taskId).toBe(id)
    } else {
      expect(related.children.view.sections[0].rows).toHaveLength(1)
      expect(related.children.view.owner).toEqual({ type: "tasks", id })
    }
  }
)

test("phase tracker counts direct tasks, even when the displayed tree includes blocked and nested work", async () => {
  const t = convexTest(schema, modules)
  const { client } = await withVolunteerTestClient(t)
  const { id, phaseId, emptyPhaseId } = await t.run(async (ctx) => {
    const id = await insertBlankCompetition(ctx)
    const phaseId = await insertCompetitionPhase(ctx, id, "Plan", "a")
    const emptyPhaseId = await insertCompetitionPhase(ctx, id, "Empty", "b")
    const parent = { type: "phases", id: phaseId } as const
    const blockedTaskId = await insertSeedTask(ctx, {
      parent,
      order: "a",
      status: "in-progress",
    })
    const blockingTaskId = await insertSeedTask(ctx, {
      parent,
      order: "b",
      status: "to-do",
    })
    await ctx.db.insert("taskBlockers", { blockedTaskId, blockingTaskId })
    await insertSeedTask(ctx, {
      parent: { type: "tasks", id: blockedTaskId },
      order: "a",
      status: "to-do",
    })
    return { id, phaseId, emptyPhaseId }
  })
  for (const current of [phaseId, emptyPhaseId, null]) {
    await t.run(async (ctx) =>
      ctx.db.patch("competitions", id, { phaseId: current })
    )
    const tree = await client.query(api.tasks.queries.getSubtaskView, {
      owner: { type: "competitions", id },
      today,
    })
    expect(tree.currentPhaseProgress.phase?._id ?? null).toBe(current)
    expect(tree.currentPhaseProgress.progress.total).toBe(
      current === phaseId ? 2 : 0
    )
    expect(tree.sections[0].rows).toHaveLength(3)
    if (current === phaseId)
      expect(tree.currentPhaseProgress.progress).toMatchObject({
        total: 2,
        blocked: 1,
      })
  }
})

test("trees larger than the preload limit still return every phase and row in order", async () => {
  const t = convexTest(schema, modules)
  const { client } = await withVolunteerTestClient(t)
  const { id, lastId, first } = await t.run(async (ctx) => {
    const id = await insertBlankCompetition(ctx)
    const first = await insertCompetitionPhase(ctx, id, "First", "a")
    const second = await insertCompetitionPhase(ctx, id, "Second", "b")
    for (let i = 0; i < 200; i++) {
      await insertSeedTask(ctx, {
        parent: { type: "phases", id: first },
        order: String(i).padStart(3, "0"),
      })
    }
    const lastId = await insertSeedTask(ctx, {
      parent: { type: "phases", id: second },
      order: "a",
    })
    return { id, lastId, first }
  })
  const tree = await client.query(api.tasks.queries.getSubtaskView, {
    owner: { type: "competitions", id },
    today,
  })
  expect(tree.sections.map((section) => section.rows.length)).toEqual([200, 1])
  expect(tree.sections[1].rows[0].task._id).toBe(lastId)
  await t.mutation(internal.tasks.migrations.backfillTaskIndexes, {
    cursor: null,
    oneBatchOnly: true,
    batchSize: 201,
    dryRun: false,
  })
  await client.run(async (ctx) => {
    const indexed = await ctx.runQuery(api.tasks.queries.getSubtaskView, {
      owner: { type: "competitions", id },
      today,
    })
    expect(indexed).toEqual(tree)
    expect(
      (await ctx.meta.getTransactionMetrics()).databaseQueries.used
    ).toBeLessThan(30)
  })
  const nested = await t.run(
    async (ctx) =>
      await insertSeedTask(ctx, {
        parent: { type: "tasks", id: tree.sections[0].rows[0].task._id },
        order: "a",
      })
  )
  const expanded = await client.query(api.tasks.queries.getSubtaskView, {
    owner: { type: "competitions", id },
    today,
  })
  expect(expanded.sections[0].phase?._id).toBe(first)
  expect(expanded.sections[0].rows).toHaveLength(201)
  expect(expanded.sections[0].rows[1].task._id).toBe(nested)
})

test("indexed boards load only matching phase trees and still resolve external blockers", async () => {
  const t = convexTest(schema, modules)
  const { client, userId } = await withVolunteerTestClient(t)
  const { competitionId, phaseId, teamId, otherId } = await t.run(
    async (ctx) => {
      const competitionId = await insertBlankCompetition(ctx)
      const otherId = await insertBlankCompetition(ctx)
      const phaseId = await insertCompetitionPhase(
        ctx,
        competitionId,
        "Plan",
        "a"
      )
      const second = await insertCompetitionPhase(
        ctx,
        competitionId,
        "Second",
        "b"
      )
      const otherPhase = await insertCompetitionPhase(
        ctx,
        otherId,
        "Other",
        "a"
      )
      const teamId = await ctx.db.insert("teams", { name: "Events team" })
      const parentId = await insertSeedTask(ctx, {
        parent: { type: "phases", id: phaseId },
        kind: "flow",
        order: "a",
        status: "to-do",
      })
      const blockedTaskId = await insertSeedTask(ctx, {
        parent: { type: "tasks", id: parentId },
        order: "a",
        status: "to-do",
      })
      await ctx.db.patch("tasks", blockedTaskId, {
        assigneeIds: [userId],
        owner: { type: "teams", id: teamId },
      })
      const blockingTaskId = await insertSeedTask(ctx, {
        parent: { type: "phases", id: second },
        order: "a",
        status: "to-do",
      })
      await ctx.db.insert("taskBlockers", { blockedTaskId, blockingTaskId })
      for (let i = 0; i < 40; i++)
        await insertSeedTask(ctx, {
          parent: { type: "phases", id: otherPhase },
          order: String(i),
        })
      return { competitionId, phaseId, teamId, otherId }
    }
  )
  const all = await client.query(api.tasks.board.listForBoard, {})
  const { rows, reads } = await client.run(async (ctx) => {
    const rows = await ctx.runQuery(api.tasks.board.listForBoard, { phaseId })
    const metrics = await ctx.meta.getTransactionMetrics()
    return { rows, reads: metrics.documentsRead.used }
  })
  expect(reads).toBeLessThan(20)
  expect(rows).toEqual(all.filter((row) => row.phaseId === phaseId))
  expect(rows[1].openBlockers.length).toBe(1)
  expect(
    await client.query(api.tasks.board.listForBoard, { competitionId })
  ).toEqual(all.filter((row) => row.root.id === competitionId))
  for (const scope of [
    { teamId },
    { teamId, phaseId, competitionId, assignedToMe: true },
  ]) {
    expect(await client.query(api.tasks.board.listForBoard, scope)).toEqual([
      rows[1],
    ])
  }
  expect(
    await client.query(api.tasks.board.listForBoard, {
      phaseId,
      competitionId: otherId,
    })
  ).toEqual([])
  expect(
    await client.query(api.tasks.board.listForBoard, { phaseId: "invalid" })
  ).toEqual([])
})

test("a project member page reads membership rows and shared profiles once", async () => {
  const t = convexTest(schema, modules)
  const { id, viewerId, leadUserId } = await t.run(async (ctx) => {
    const id = await insertBlankProject(ctx)
    const viewerId = await insertTestUser(ctx, "Member")
    const leadUserId = await insertTestUser(ctx, "Lead")
    await ctx.db.patch("projects", id, { leadUserId })
    for (const userId of [viewerId, leadUserId]) {
      await ctx.db.insert("projectMembers", {
        projectId: id,
        member: { type: "users", id: userId },
      })
    }
    return { id, viewerId, leadUserId }
  })
  await t.withIdentity({ subject: viewerId }).run(async (ctx) => {
    const page = await ctx.runQuery(api.projects.queries.getPageRoot, { id })
    expect(page).toMatchObject({
      canUpdate: true,
      lead: { _id: leadUserId },
      members: [{ _id: leadUserId }, { _id: viewerId }],
    })
    expect(
      (await ctx.meta.getTransactionMetrics()).documentsRead.used
    ).toBeLessThanOrEqual(6)
  })
})

test("blocker choices use one root scan regardless of nested candidates", async () => {
  const t = convexTest(schema, modules)
  const { client } = await withVolunteerTestClient(t)
  const taskId = await t.run(async (ctx) => {
    const phaseId = await insertCompetitionPhase(
      ctx,
      await insertBlankCompetition(ctx),
      "Plan",
      "a"
    )
    const taskId = await insertSeedTask(ctx, {
      parent: { type: "phases", id: phaseId },
      order: "a",
    })
    for (let i = 0; i < 40; i++)
      await insertSeedTask(ctx, {
        parent: { type: "tasks", id: taskId },
        order: String(i),
      })
    return taskId
  })
  await client.run(async (ctx) => {
    const choices = await ctx.runQuery(
      api.tasks.blockers.queries.listPotentialBlockers,
      { taskId }
    )
    expect(choices).toHaveLength(40)
    const metrics = await ctx.meta.getTransactionMetrics()
    expect(metrics.databaseQueries.used).toBeLessThanOrEqual(10)
    expect(metrics.documentsRead.used).toBeLessThanOrEqual(46)
  })
})

test("saved filters and subscriptions respect directory and root access", async () => {
  const t = convexTest(schema, modules)
  const {
    viewer,
    other,
    team,
    visible,
    hidden,
    first,
    second,
    privatePhase,
    projectId,
  } = await t.run(async (ctx) => {
    const viewer = await insertTestUser(ctx, "Organiser")
    const other = await insertTestUser(ctx, "Other")
    const team = await ctx.db.insert("teams", { name: "Other team" })
    const visible = await insertBlankCompetition(ctx)
    const hidden = await insertBlankCompetition(ctx)
    await ctx.db.patch("competitions", visible, {
      people: { organisers: [viewer], compLead: null, leadDelegate: null },
    })
    const first = await insertCompetitionPhase(ctx, visible, "First", "a")
    const second = await insertCompetitionPhase(ctx, hidden, "Second", "a")
    const projectId = await insertBlankProject(ctx)
    const privatePhase = await insertProjectPhase(
      ctx,
      projectId,
      "Private",
      "a"
    )
    return {
      viewer,
      other,
      team,
      visible,
      hidden,
      first,
      second,
      privatePhase,
      projectId,
    }
  })
  const client = t.withIdentity({ subject: viewer })
  const args = {
    userIds: [viewer, other, viewer],
    teamIds: [team],
    phaseIds: [first, second, privatePhase, first],
    competitionIds: [visible, hidden, "invalid"],
    labelIds: [],
  }
  const result = await client.query(api.tasks.filterChips.resolveEntities, args)
  expect(result).toMatchObject({
    users: [{ _id: viewer }],
    teams: [],
    phases: [{ _id: first }],
    competitions: [{ _id: visible }],
  })
  const object = { type: "projects", id: projectId } as const
  await expect(
    client.query(api.phases.queries.listForOwner, { owner: object })
  ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } })
  await expect(
    client.mutation(api.subscriptions.index.setSubscription, {
      object,
      subscribe: true,
    })
  ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } })
  await t.run((ctx) =>
    ctx.db.insert("projectMembers", {
      projectId,
      member: { type: "users", id: viewer },
    })
  )
  const member = await client.query(api.tasks.filterChips.resolveEntities, args)
  expect(member.phases.map((phase) => phase._id)).toEqual([first, privatePhase])
  await client.mutation(api.subscriptions.index.setSubscription, {
    object,
    subscribe: true,
  })
  expect(
    (await client.query(api.projects.queries.getPageRoot, { id: projectId }))
      ?.isWatching
  ).toBe(true)
})

test("project cards use the requested scope and enforce access for every project", async () => {
  const t = convexTest(schema, modules)
  const { viewer, teamId, globalId, teamProjectId } = await t.run(
    async (ctx) => {
      const viewer = await insertTestUser(ctx, "Member")
      const teamId = await ctx.db.insert("teams", { name: "Team" })
      await ctx.db.insert("teamMemberships", { userId: viewer, teamId })
      const globalId = await insertBlankProject(ctx)
      await insertBlankProject(ctx)
      await ctx.db.insert("projectMembers", {
        projectId: globalId,
        member: { type: "users", id: viewer },
      })
      const teamProjectId = await insertBlankProject(ctx, {
        type: "teams",
        id: teamId,
      })
      return { viewer, teamId, globalId, teamProjectId }
    }
  )
  const client = t.withIdentity({ subject: viewer })
  const list = api.projects.queries.listCards
  expect(await client.query(list, { scope: { type: "global" } })).toMatchObject(
    [{ _id: globalId }]
  )
  expect(
    await client.query(list, { scope: { type: "teams", id: teamId } })
  ).toMatchObject([{ _id: teamProjectId }])
  await expect(
    t.query(list, { scope: { type: "global" } })
  ).rejects.toMatchObject({ data: { code: "UNAUTHENTICATED" } })
})

test("task headers and children share indexed sibling status without loading board fields", async () => {
  const t = convexTest({ schema, modules, transactionLimits: true })
  const { client } = await withVolunteerTestClient(t)
  const id = await t.run(async (ctx) => {
    const phaseId = await insertCompetitionPhase(
      ctx,
      await insertBlankCompetition(ctx),
      "Plan",
      "a"
    )
    const parent = { type: "phases", id: phaseId } as const
    const id = await insertSeedTask(ctx, { parent, order: "a" })
    const blockingTaskId = await insertSeedTask(ctx, {
      parent,
      order: "b",
      name: "Permit",
      status: "to-do",
    })
    for (const order of generateNKeysBetween(null, null, 40).reverse()) {
      const taskId = await insertSeedTask(ctx, {
        parent: { type: "tasks", id },
        order,
        status: "to-do",
      })
      const teamId = await ctx.db.insert("teams", {
        name: "Reviewer " + order,
      })
      await ctx.db.insert("taskReviewers", {
        taskId,
        reviewer: { type: "teams", id: teamId },
        approvedAt: null,
        approvedBy: null,
      })
      await ctx.db.insert("taskBlockers", {
        blockedTaskId: taskId,
        blockingTaskId,
      })
    }
    return id
  })
  function measure<T>(read: (ctx: QueryCtx) => Promise<T>) {
    return client.run(async (ctx) => {
      const result = await read(ctx)
      const metrics = await ctx.meta.getTransactionMetrics()
      return {
        result,
        queries: metrics.databaseQueries.used,
        reads: metrics.documentsRead.used,
      }
    })
  }
  const measureChildren = () =>
    measure((ctx) =>
      ctx.runQuery(api.tasks.queries.getRelatedWork, { id, today })
    )
  const before = await measureChildren()
  expect(before.queries).toBeLessThan(220)
  expect(before.reads).toBeLessThan(135)
  const { children } = before.result
  if (children.kind !== "standard") throw new Error("Expected standard tasks")
  const rows = children.view.sections[0].rows
  expect(rows).toHaveLength(40)
  for (const row of rows) expect(row.openBlockers).toEqual(["Permit"])
  const measureHeader = () =>
    measure((ctx) =>
      ctx.runQuery(api.tasks.queries.getPageRoot, { id: rows[0].task._id })
    )
  const beforeHeader = await measureHeader()
  const backfill = (batchSize: number) =>
    t.mutation(internal.tasks.migrations.backfillTaskIndexes, {
      oneBatchOnly: true,
      batchSize,
      cursor: null,
      dryRun: false,
    })
  await backfill(3)
  expect((await measureChildren()).result).toEqual(before.result)
  await backfill(50)
  const after = await measureChildren()
  expect(after.result).toEqual(before.result)
  expect(after.queries).toBeLessThan(20)
  expect(after.reads).toBeLessThan(150)
  const afterHeader = await measureHeader()
  expect(afterHeader.result).toEqual(beforeHeader.result)
  expect(afterHeader.queries).toBeLessThan(20)
  expect(afterHeader.reads).toBeLessThan(115)
})
