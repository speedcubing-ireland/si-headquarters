/// <reference types="vite/client" />

import { convexTest } from "convex-test"
import { describe, expect, test } from "vitest"
import { api } from "@/convex/_generated/api"
import schema from "@/convex/schema"
import { modules } from "@/convex/test.setup"
import {
  insertBlankProject,
  insertProjectPhase,
  withVolunteerTestClient,
  readStandardSubtasks,
  insertBlankCompetition,
  insertCompetitionPhase,
  insertSeedTask,
} from "@/convex/testHelpers"

const TEST_TODAY = "2026-06-08"

describe("subtask view", () => {
  test("task owner returns a single pseudo-phase with hydrated task rows", async () => {
    const t = convexTest(schema, modules)
    const { client } = await withVolunteerTestClient(t)
    const { parentId, childId, grandchildId, labelId, ownerId, assigneeId } =
      await t.run(async (ctx) => {
        const competitionId = await insertBlankCompetition(ctx)
        const phaseId = await insertCompetitionPhase(
          ctx,
          competitionId,
          "Setup",
          "a"
        )
        const parentId = await insertSeedTask(ctx, {
          name: "Build website",
          parent: { type: "phases", id: phaseId },
          order: "a",
          status: "in-progress",
        })
        const childId = await insertSeedTask(ctx, {
          name: "Draft content",
          parent: { type: "tasks", id: parentId },
          order: "a",
          status: "done",
        })
        const grandchildId = await insertSeedTask(ctx, {
          name: "Review copy",
          parent: { type: "tasks", id: childId },
          order: "a",
          status: "done",
        })
        const labelId = await ctx.db.insert("taskLabels", {
          code: "content",
          name: "Content",
          color: "emerald",
        })
        const ownerId = await ctx.db.insert("users", { name: "Owner User" })
        const assigneeId = await ctx.db.insert("users", {
          name: "Assignee User",
        })
        await Promise.all([
          ctx.db.insert("taskLabelAssignments", {
            phaseId,
            taskId: childId,
            labelId,
          }),
          ctx.db.patch("tasks", childId, {
            owner: { type: "users", id: ownerId },
            assigneeIds: [assigneeId],
            dueDate: "2026-05-25",
          }),
        ])

        return { parentId, childId, grandchildId, labelId, ownerId, assigneeId }
      })

    const view = await readStandardSubtasks(client, parentId, TEST_TODAY)

    expect(view.owner).toEqual({ type: "tasks", id: parentId })
    expect(view.sections).toHaveLength(1)
    expect(view.sections[0].title).toBe("Subtasks")
    expect(view.sections[0].progress).toMatchObject({
      total: 1,
      terminalComplete: 1,
      done: 1,
    })
    expect(view.sections[0].rows).toHaveLength(1)
    const [childRow] = view.sections[0].rows
    expect(childRow.task._id).toBe(childId)
    expect(childRow.task.name).toBe("Draft content")
    expect(childRow.task.dueDate).toBe("2026-05-25")
    expect(childRow.labels).toEqual([
      {
        _id: labelId,
        code: "content",
        name: "Content",
        color: "emerald",
      },
    ])
    expect(childRow.owner?.type).toBe("users")
    expect(childRow.owner?._id).toBe(ownerId)
    expect(childRow.parent).toBeNull()
    expect(childRow.statusView.progress).toMatchObject({ done: 1, total: 1 })
    expect(childRow.subtaskSummary).toEqual([
      {
        _id: grandchildId,
        name: "Review copy",
        status: "done",
      },
    ])
    expect(childRow.assignees.userIds).toEqual([assigneeId])
  })

  test("competition owner returns ordered real phase sections", async () => {
    const t = convexTest(schema, modules)
    const { client } = await withVolunteerTestClient(t)
    const { competitionId, conceptPhaseId, currentPhaseId, currentTaskId } =
      await t.run(async (ctx) => {
        const competitionId = await insertBlankCompetition(ctx)
        const conceptPhaseId = await insertCompetitionPhase(
          ctx,
          competitionId,
          "Concept",
          "a"
        )
        const currentPhaseId = await insertCompetitionPhase(
          ctx,
          competitionId,
          "Pre-Announcement",
          "b"
        )
        await ctx.db.patch("competitions", competitionId, {
          phaseId: currentPhaseId,
        })
        await insertSeedTask(ctx, {
          name: "Book venue",
          parent: { type: "phases", id: conceptPhaseId },
          order: "a",
          status: "done",
        })
        const currentTaskId = await insertSeedTask(ctx, {
          name: "Publish site",
          parent: { type: "phases", id: currentPhaseId },
          order: "a",
          status: "to-do",
        })

        return { competitionId, conceptPhaseId, currentPhaseId, currentTaskId }
      })

    const view = await client.query(api.tasks.queries.getSubtaskView, {
      owner: { type: "competitions", id: competitionId },
      today: TEST_TODAY,
    })

    expect(view.owner).toEqual({ type: "competitions", id: competitionId })
    expect(
      view.sections.map((section) => ({
        title: section.title,
        phaseId: section.phase?._id,
        isCurrent: section.isCurrent,
        done: section.progress.done,
        total: section.progress.total,
        rowIds: section.rows.map((row) => row.task._id),
      }))
    ).toEqual([
      {
        title: "Concept",
        phaseId: conceptPhaseId,
        isCurrent: false,
        done: 1,
        total: 1,
        rowIds: [view.sections[0].rows[0].task._id],
      },
      {
        title: "Pre-Announcement",
        phaseId: currentPhaseId,
        isCurrent: true,
        done: 0,
        total: 1,
        rowIds: [currentTaskId],
      },
    ])
  })

  test("previous phase sections count carry-over overdue tasks", async () => {
    const t = convexTest(schema, modules)
    const { client } = await withVolunteerTestClient(t)
    const { competitionId } = await t.run(async (ctx) => {
      const competitionId = await insertBlankCompetition(ctx)
      const conceptPhaseId = await insertCompetitionPhase(
        ctx,
        competitionId,
        "Concept",
        "a"
      )
      const currentPhaseId = await insertCompetitionPhase(
        ctx,
        competitionId,
        "Pre-Announcement",
        "b"
      )
      await ctx.db.patch("competitions", competitionId, {
        phaseId: currentPhaseId,
      })
      await insertSeedTask(ctx, {
        name: "Left behind",
        parent: { type: "phases", id: conceptPhaseId },
        order: "a",
        status: "to-do",
      })
      await insertSeedTask(ctx, {
        name: "Finished in concept",
        parent: { type: "phases", id: conceptPhaseId },
        order: "b",
        status: "done",
      })
      await insertSeedTask(ctx, {
        name: "Current work",
        parent: { type: "phases", id: currentPhaseId },
        order: "a",
        status: "to-do",
      })
      return { competitionId }
    })

    const view = await client.query(api.tasks.queries.getSubtaskView, {
      owner: { type: "competitions", id: competitionId },
      today: TEST_TODAY,
    })

    expect(
      view.sections.map((section) => ({
        title: section.title,
        overdueCount: section.overdueCount,
      }))
    ).toEqual([
      { title: "Concept", overdueCount: 1 },
      { title: "Pre-Announcement", overdueCount: 0 },
    ])
  })

  test("uses the supplied date as the overdue boundary", async () => {
    const t = convexTest(schema, modules)
    const { client } = await withVolunteerTestClient(t)
    const competitionId = await t.run(async (ctx) => {
      const competitionId = await insertBlankCompetition(ctx)
      const phaseId = await insertCompetitionPhase(
        ctx,
        competitionId,
        "Operations",
        "a"
      )
      await ctx.db.patch("competitions", competitionId, { phaseId })
      await insertSeedTask(ctx, {
        name: "Due yesterday",
        parent: { type: "phases", id: phaseId },
        order: "a",
        status: "to-do",
        dueDate: "2026-06-07",
      })
      await insertSeedTask(ctx, {
        name: "Due today",
        parent: { type: "phases", id: phaseId },
        order: "b",
        status: "to-do",
        dueDate: TEST_TODAY,
      })
      return competitionId
    })

    const view = await client.query(api.tasks.queries.getSubtaskView, {
      owner: { type: "competitions", id: competitionId },
      today: TEST_TODAY,
    })

    expect(view.sections[0]?.overdueCount).toBe(1)
  })

  test("flow, done, and cancelled tasks do not contribute nested subtask rows", async () => {
    const t = convexTest(schema, modules)
    const { client } = await withVolunteerTestClient(t)
    const parentId = await t.run(async (ctx) => {
      const competitionId = await insertBlankCompetition(ctx)
      const phaseId = await insertCompetitionPhase(
        ctx,
        competitionId,
        "Operations",
        "a"
      )
      const parentId = await insertSeedTask(ctx, {
        name: "Parent task",
        parent: { type: "phases", id: phaseId },
        order: "a",
        status: "in-progress",
      })

      const flowTaskId = await insertSeedTask(ctx, {
        name: "Flow child",
        parent: { type: "tasks", id: parentId },
        order: "a",
        kind: "flow",
        status: "in-progress",
      })
      await insertSeedTask(ctx, {
        name: "Hidden flow grandchild",
        parent: { type: "tasks", id: flowTaskId },
        order: "a",
        status: "to-do",
      })

      const doneTaskId = await insertSeedTask(ctx, {
        name: "Done child",
        parent: { type: "tasks", id: parentId },
        order: "b",
        status: "done",
      })
      await insertSeedTask(ctx, {
        name: "Hidden done grandchild",
        parent: { type: "tasks", id: doneTaskId },
        order: "a",
        status: "done",
      })

      const cancelledTaskId = await insertSeedTask(ctx, {
        name: "Cancelled child",
        parent: { type: "tasks", id: parentId },
        order: "c",
        status: "cancelled",
      })
      await insertSeedTask(ctx, {
        name: "Hidden cancelled grandchild",
        parent: { type: "tasks", id: cancelledTaskId },
        order: "a",
        status: "to-do",
      })

      const openTaskId = await insertSeedTask(ctx, {
        name: "Open child",
        parent: { type: "tasks", id: parentId },
        order: "d",
        status: "in-progress",
      })
      await insertSeedTask(ctx, {
        name: "Visible open grandchild",
        parent: { type: "tasks", id: openTaskId },
        order: "a",
        status: "to-do",
      })

      return parentId
    })

    const view = await readStandardSubtasks(client, parentId, TEST_TODAY)

    expect(view.sections).toHaveLength(1)
    expect(
      view.sections[0].rows.map((row) => ({
        name: row.task.name,
        parent: row.parent?.name ?? null,
      }))
    ).toEqual([
      { name: "Flow child", parent: null },
      { name: "Done child", parent: null },
      { name: "Cancelled child", parent: null },
      { name: "Open child", parent: null },
      {
        name: "Visible open grandchild",
        parent: "Open child",
      },
    ])
  })
})

describe("project subtask view", () => {
  test("returns phase sections for project owners", async () => {
    const t = convexTest(schema, modules)
    const { client } = await withVolunteerTestClient(t)

    const projectId = await t.run(async (ctx) => {
      const projectId = await insertBlankProject(ctx)
      const phaseId = await insertProjectPhase(ctx, projectId, "Planning", "a")
      await ctx.db.patch("projects", projectId, { phaseId })
      await insertSeedTask(ctx, {
        name: "Project task",
        parent: { type: "phases", id: phaseId },
        order: "a",
        status: "to-do",
      })
      return projectId
    })

    const view = await client.query(api.tasks.queries.getSubtaskView, {
      owner: { type: "projects", id: projectId },
      today: TEST_TODAY,
    })

    expect(view.owner).toEqual({ type: "projects", id: projectId })
    expect(view.sections.map((section) => section.title)).toEqual(["Planning"])
    expect(view.sections[0]?.rows).toHaveLength(1)
  })
})
