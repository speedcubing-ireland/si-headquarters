/// <reference types="vite/client" />

import { convexTest } from "convex-test"
import { describe, expect, test } from "vitest"
import { api } from "@/convex/_generated/api"
import type { NotificationEvent } from "@/convex/notifications/validators"
import type { Id } from "@/convex/_generated/dataModel"
import type { MutationCtx } from "@/convex/_generated/server"
import schema from "@/convex/schema"
import { TEAM_NAMES } from "@/convex/permissions/shared"
import {
  linkOwnerDiscordChannel,
  seedPhaseTask,
  insertTestUser,
  insertBlankCompetition,
  insertCompetitionPhase,
  insertSeedTask,
  seedTaskPhaseId,
  seedVolunteerTestUser,
  withVolunteerTestClient,
} from "@/convex/testHelpers"
import { modules } from "@/convex/test.setup"
import { installFakeConvexTimers } from "@/convex/testing/fakeConvexTimers.testSupport"

installFakeConvexTimers()

async function insertTeam(
  ctx: MutationCtx,
  name = "Test Team"
): Promise<Id<"teams">> {
  return await ctx.db.insert("teams", { name })
}

describe("task reviews", () => {
  test("reports no reviews", async () => {
    const t = convexTest(schema, modules)
    const { client: user } = await withVolunteerTestClient(t)
    const taskId = await t.run(async (ctx) =>
      seedPhaseTask(ctx, {
        order: "a",
        status: "to-do",
      })
    )

    const review = (
      await user.query(api.tasks.queries.getPageRoot, { id: taskId })
    ).statusView.review

    expect(review).toMatchObject({
      status: "not-required",
      hasReviews: false,
      hasPendingReviews: false,
      isApproved: false,
      isOverridden: false,
    })
  })

  test("adds user and team reviewers idempotently and reports pending reviews", async () => {
    const t = convexTest(schema, modules)
    const { actorId, taskId, reviewerId, teamId } = await t.run(async (ctx) => {
      const actorId = await seedVolunteerTestUser(ctx, "Actor")
      const reviewerId = await insertTestUser(ctx, "Reviewer")
      const teamId = await insertTeam(ctx, "Competitions Team")
      const taskId = await seedPhaseTask(ctx, {
        order: "a",
        status: "to-do",
      })
      return { actorId, taskId, reviewerId, teamId }
    })
    const actor = t.withIdentity({ subject: actorId })

    await actor.mutation(api.tasks.reviews.mutations.addReviewer, {
      taskId,
      reviewer: { type: "users", id: reviewerId },
    })
    await actor.mutation(api.tasks.reviews.mutations.addReviewer, {
      taskId,
      reviewer: { type: "users", id: reviewerId },
    })
    await actor.mutation(api.tasks.reviews.mutations.addReviewer, {
      taskId,
      reviewer: { type: "teams", id: teamId },
    })

    const details = await actor.query(api.tasks.queries.getPageRoot, {
      id: taskId,
    })

    expect(details.statusView.review).toMatchObject({
      status: "pending",
      hasReviews: true,
      hasPendingReviews: true,
      isApproved: false,
      isOverridden: false,
    })
    expect(details.reviewDetails.reviewers).toHaveLength(2)
    expect(
      details.reviewDetails.reviewers
        .map((reviewer) => reviewer.reviewer.type)
        .sort()
    ).toEqual(["teams", "users"])
  })

  test("requires every reviewer to approve and supports revoking approvals", async () => {
    const t = convexTest(schema, modules)
    const { actorId, taskId, reviewerId, teamId } = await t.run(async (ctx) => {
      const actorId = await seedVolunteerTestUser(ctx, "Actor")
      const reviewerId = await insertTestUser(ctx, "Reviewer")
      const teamId = await insertTeam(ctx, "Graphics Team")
      const taskId = await seedPhaseTask(ctx, {
        order: "a",
        status: "to-do",
      })
      return { actorId, taskId, reviewerId, teamId }
    })
    const actor = t.withIdentity({ subject: actorId })

    await actor.mutation(api.tasks.reviews.mutations.addReviewer, {
      taskId,
      reviewer: { type: "users", id: reviewerId },
    })
    await actor.mutation(api.tasks.reviews.mutations.addReviewer, {
      taskId,
      reviewer: { type: "teams", id: teamId },
    })
    await actor.mutation(api.tasks.reviews.mutations.approveReviewer, {
      taskId,
      reviewer: { type: "users", id: reviewerId },
    })

    const review = (
      await actor.query(api.tasks.queries.getPageRoot, { id: taskId })
    ).statusView.review
    expect(review).toMatchObject({
      status: "pending",
      hasPendingReviews: true,
      isApproved: false,
    })

    await actor.mutation(api.tasks.reviews.mutations.approveReviewer, {
      taskId,
      reviewer: { type: "teams", id: teamId },
    })
    let details = await actor.query(api.tasks.queries.getPageRoot, {
      id: taskId,
    })
    expect(details.statusView.review).toMatchObject({
      status: "approved",
      hasPendingReviews: false,
      isApproved: true,
    })
    expect(
      details.reviewDetails.reviewers.every(
        (reviewer) => reviewer.approvedAt !== null && reviewer.approved
      )
    ).toBe(true)

    const approvals = await t.run((ctx) =>
      Promise.all(
        details.reviewDetails.reviewers.map(({ _id }) =>
          ctx.db.get("taskReviewers", _id)
        )
      )
    )
    expect(approvals.map((row) => row?.approvedBy)).toEqual([actorId, actorId])
    await actor.mutation(api.tasks.reviews.mutations.revokeReviewerApproval, {
      taskId,
      reviewer: { type: "teams", id: teamId },
    })
    details = await actor.query(api.tasks.queries.getPageRoot, { id: taskId })
    expect(details.statusView.review).toMatchObject({
      status: "pending",
      hasPendingReviews: true,
      isApproved: false,
    })
    expect(
      details.reviewDetails.reviewers.find(
        (reviewer) => reviewer.reviewer.type === "teams"
      )
    ).toMatchObject({
      approvedAt: null,
      approved: false,
    })
  })

  test("removing the last reviewer returns the task to not-required", async () => {
    const t = convexTest(schema, modules)
    const { actorId, taskId, reviewerId } = await t.run(async (ctx) => {
      const actorId = await seedVolunteerTestUser(ctx, "Actor")
      const reviewerId = await insertTestUser(ctx, "Reviewer")
      const taskId = await seedPhaseTask(ctx, {
        order: "a",
        status: "to-do",
      })
      return { actorId, taskId, reviewerId }
    })
    const actor = t.withIdentity({ subject: actorId })

    await actor.mutation(api.tasks.reviews.mutations.addReviewer, {
      taskId,
      reviewer: { type: "users", id: reviewerId },
    })
    await actor.mutation(api.tasks.reviews.mutations.removeReviewer, {
      taskId,
      reviewer: { type: "users", id: reviewerId },
    })
    const details = await actor.query(api.tasks.queries.getPageRoot, {
      id: taskId,
    })

    expect(details.statusView.review).toMatchObject({
      status: "not-required",
      hasReviews: false,
      hasPendingReviews: false,
      isApproved: false,
    })
    expect(details.reviewDetails.reviewers).toEqual([])
  })

  test("approval override marks reviews approved until the override is removed", async () => {
    const t = convexTest(schema, modules)
    const { actorId, taskId, reviewerId } = await t.run(async (ctx) => {
      const actorId = await seedVolunteerTestUser(ctx, "Actor")
      const reviewerId = await insertTestUser(ctx, "Reviewer")
      const taskId = await seedPhaseTask(ctx, {
        order: "a",
        status: "to-do",
      })
      await linkOwnerDiscordChannel(ctx, taskId)
      return { actorId, taskId, reviewerId }
    })
    const actor = t.withIdentity({ subject: actorId })

    await actor.mutation(api.tasks.reviews.mutations.addReviewer, {
      taskId,
      reviewer: { type: "users", id: reviewerId },
    })
    await actor.mutation(api.tasks.reviews.mutations.overrideApproval, {
      taskId,
    })
    let details = await actor.query(api.tasks.queries.getPageRoot, {
      id: taskId,
    })

    expect(details.statusView.review).toMatchObject({
      status: "approved",
      hasReviews: true,
      hasPendingReviews: false,
      isApproved: true,
      isOverridden: true,
    })
    expect(details.reviewDetails.override).toMatchObject({
      overriddenBy: { _id: actorId },
    })

    await actor.mutation(api.tasks.reviews.mutations.removeApprovalOverride, {
      taskId,
    })
    details = await actor.query(api.tasks.queries.getPageRoot, { id: taskId })
    expect(details.statusView.review).toMatchObject({
      status: "pending",
      hasPendingReviews: true,
      isApproved: false,
      isOverridden: false,
    })
    expect(details.reviewDetails.override).toBe(null)
  })

  test("returns UI reviewer details with reviewer names and override public user", async () => {
    const t = convexTest(schema, modules)
    const { actorId, taskId, reviewerId, teamId } = await t.run(async (ctx) => {
      const actorId = await seedVolunteerTestUser(ctx, "Actor")
      const reviewerId = await insertTestUser(ctx, "Reviewer")
      const teamId = await insertTeam(ctx, "Competitions Team")
      const taskId = await seedPhaseTask(ctx, {
        order: "a",
        status: "to-do",
      })
      await linkOwnerDiscordChannel(ctx, taskId)
      return { actorId, taskId, reviewerId, teamId }
    })
    const actor = t.withIdentity({ subject: actorId })

    await actor.mutation(api.tasks.reviews.mutations.addReviewer, {
      taskId,
      reviewer: { type: "users", id: reviewerId },
    })
    await actor.mutation(api.tasks.reviews.mutations.addReviewer, {
      taskId,
      reviewer: { type: "teams", id: teamId },
    })
    await actor.mutation(api.tasks.reviews.mutations.approveReviewer, {
      taskId,
      reviewer: { type: "users", id: reviewerId },
    })
    await actor.mutation(api.tasks.reviews.mutations.overrideApproval, {
      taskId,
    })

    const details = await actor.query(api.tasks.queries.getPageRoot, {
      id: taskId,
    })

    expect(details.statusView.review).toMatchObject({
      status: "approved",
      hasReviews: true,
      hasPendingReviews: false,
      isApproved: true,
      isOverridden: true,
    })
    expect(details.reviewDetails.reviewers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          reviewer: { type: "users", id: reviewerId },
          name: "Reviewer",
          approved: true,
        }),
        expect.objectContaining({
          reviewer: { type: "teams", id: teamId },
          name: "Competitions Team",
          approved: false,
        }),
      ])
    )
    expect(details.reviewDetails.override).toMatchObject({
      overriddenBy: {
        _id: actorId,
        name: "Actor",
      },
    })
  })

  test("reviewer choices use the scoped directory without the old account cap", async () => {
    const t = convexTest(schema, modules)
    const { actorId, teamId, userId, disabledId, unrelatedId, taskId } =
      await t.run(async (ctx) => {
        const actorId = await insertTestUser(ctx, "Competition organiser")
        const unrelatedId = await insertTestUser(ctx, "Unrelated organiser")
        const disabledId = await seedVolunteerTestUser(
          ctx,
          "Disabled volunteer"
        )
        await ctx.db.patch("users", disabledId, { disabled: true })
        for (let index = 0; index < 100; index++)
          await insertTestUser(ctx, `Organiser ${String(index)}`)
        const userId = await seedVolunteerTestUser(ctx, "Reviewer")
        const teamId = await insertTeam(ctx, "Competitions Team")
        const competitionId = await insertBlankCompetition(ctx)
        await ctx.db.patch("competitions", competitionId, {
          people: { compLead: null, leadDelegate: null, organisers: [actorId] },
        })
        const phaseId = await insertCompetitionPhase(
          ctx,
          competitionId,
          "Setup",
          "a"
        )
        const taskId = await insertSeedTask(ctx, {
          parent: { type: "phases", id: phaseId },
          order: "a",
        })
        return { actorId, teamId, userId, disabledId, unrelatedId, taskId }
      })
    const actor = t.withIdentity({ subject: actorId })
    const scope = { type: "tasks", id: taskId } as const
    const teams = await actor.query(api.tasks.queries.listAssignmentTeams, {
      scope,
    })
    const users = await actor.query(api.users.queries.list, {
      scope,
      paginationOpts: { numItems: 50, cursor: null },
    })
    expect(teams).toEqual(
      expect.arrayContaining([
        {
          _id: teamId,
          name: "Competitions Team",
        },
      ])
    )
    expect(new Set(users.page.map((user) => user._id))).toEqual(
      new Set([userId])
    )
    const organisers = await actor.query(
      api.users.queries.listScopeOrganisers,
      { scope }
    )
    expect(organisers.map((user) => user._id)).toEqual([actorId])
    expect(teams.map((team) => team.name)).not.toContain(TEAM_NAMES.VOLUNTEER)
    await expect(
      t.withIdentity({ subject: unrelatedId }).query(api.users.queries.list, {
        scope,
        paginationOpts: { numItems: 50, cursor: null },
      })
    ).rejects.toThrow()
    await actor.mutation(api.tasks.reviews.mutations.addReviewer, {
      taskId,
      reviewer: { type: "users", id: userId },
    })
    await t.run(async (ctx) => {
      await ctx.db.insert("taskReviewers", {
        phaseId: await seedTaskPhaseId(ctx, taskId),
        taskId,
        reviewer: { type: "users", id: disabledId },
        approvedAt: null,
        approvedBy: null,
      })
    })
    const details = await actor.query(api.tasks.queries.getPageRoot, {
      id: taskId,
    })
    expect(
      details.reviewDetails.reviewers.map((reviewer) => reviewer.reviewer)
    ).toEqual(
      expect.arrayContaining([
        { type: "users", id: userId },
        { type: "users", id: disabledId },
      ])
    )
    await actor.mutation(api.tasks.reviews.mutations.removeReviewer, {
      taskId,
      reviewer: { type: "users", id: disabledId },
    })
    const afterRemoval = await actor.query(api.tasks.queries.getPageRoot, {
      id: taskId,
    })
    expect(
      afterRemoval.reviewDetails.reviewers.map((reviewer) => reviewer.reviewer)
    ).toEqual([{ type: "users", id: userId }])
  })

  test("overrideApproval schedules a taskApprovalOverridden notification with the overriding user", async () => {
    const t = convexTest(schema, modules)
    const { actorId, taskId, reviewerId } = await t.run(async (ctx) => {
      const actorId = await seedVolunteerTestUser(ctx, "Manager")
      const reviewerId = await insertTestUser(ctx, "Reviewer")
      const taskId = await seedPhaseTask(ctx, {
        order: "a",
        status: "to-do",
      })
      await linkOwnerDiscordChannel(ctx, taskId)
      return { actorId, taskId, reviewerId }
    })
    const actor = t.withIdentity({ subject: actorId })

    await actor.mutation(api.tasks.reviews.mutations.addReviewer, {
      taskId,
      reviewer: { type: "users", id: reviewerId },
    })
    await actor.mutation(api.tasks.reviews.mutations.overrideApproval, {
      taskId,
    })

    const scheduledEvents = await t.run(async (ctx) => {
      const scheduled = await ctx.db.system
        .query("_scheduled_functions")
        .collect()
      return scheduled
        .filter((entry) => entry.name.includes("dispatchEvent"))
        .map((entry) => (entry.args as [{ event: NotificationEvent }])[0].event)
    })

    const overrideEvent = scheduledEvents.find(
      (event) => event.kind === "taskApprovalOverridden"
    )
    expect(overrideEvent).toMatchObject({
      kind: "taskApprovalOverridden",
      taskId,
      actorId,
    })
  })

  test("overrideApproval throws when the task owner has no linked Discord channel", async () => {
    const t = convexTest(schema, modules)
    const { actorId, taskId, reviewerId } = await t.run(async (ctx) => {
      const actorId = await seedVolunteerTestUser(ctx, "Manager")
      const reviewerId = await insertTestUser(ctx, "Reviewer")
      const taskId = await seedPhaseTask(ctx, {
        order: "a",
        status: "to-do",
      })
      return { actorId, taskId, reviewerId }
    })
    const actor = t.withIdentity({ subject: actorId })

    await actor.mutation(api.tasks.reviews.mutations.addReviewer, {
      taskId,
      reviewer: { type: "users", id: reviewerId },
    })

    await expect(
      actor.mutation(api.tasks.reviews.mutations.overrideApproval, { taskId })
    ).rejects.toThrow("Link a Discord channel")

    const scheduledEvents = await t.run(async (ctx) => {
      const scheduled = await ctx.db.system
        .query("_scheduled_functions")
        .collect()
      return scheduled
        .filter((entry) => entry.name.includes("dispatchEvent"))
        .map((entry) => (entry.args as [{ event: NotificationEvent }])[0].event)
    })

    expect(
      scheduledEvents.some((event) => event.kind === "taskApprovalOverridden")
    ).toBe(false)
  })

  test("review state reads are bounded by a per-task reviewer limit", async () => {
    const t = convexTest(schema, modules)
    const { actorId, taskId } = await t.run(async (ctx) => {
      const actorId = await seedVolunteerTestUser(ctx, "Actor")
      const taskId = await seedPhaseTask(ctx, {
        order: "a",
        status: "to-do",
      })

      for (let index = 0; index < 101; index += 1) {
        const reviewerId = await insertTestUser(
          ctx,
          `Reviewer ${String(index)}`
        )
        await ctx.db.insert("taskReviewers", {
          phaseId: await seedTaskPhaseId(ctx, taskId),
          taskId,
          reviewer: { type: "users", id: reviewerId },
          approvedAt: null,
          approvedBy: null,
        })
      }

      return { actorId, taskId }
    })
    const actor = t.withIdentity({ subject: actorId })

    await expect(
      actor.query(api.tasks.queries.getPageRoot, { id: taskId })
    ).rejects.toThrow("Task has more than 100 reviewers")
  })
})
