/// <reference types="vite/client" />

import { convexTest } from "convex-test"
import { describe, expect, test } from "vitest"
import { api } from "@/convex/_generated/api"
import { deriveTaskRootContextFromParent } from "@/convex/tasks/hierarchy"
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
  insertSeedBlocker,
} from "@/convex/testHelpers"
import { installFakeConvexTimers } from "@/convex/testing/fakeConvexTimers.testSupport"

installFakeConvexTimers()

const TEST_TODAY = "2026-06-08"

describe("task blockers", () => {
  test("addBlocker creates an edge and rejects self-block", async () => {
    const t = convexTest(schema, modules)
    const { client: actor } = await withVolunteerTestClient(t)
    const { blockedId, blockingId } = await t.run(async (ctx) => {
      const competitionId = await insertBlankCompetition(ctx)
      const phaseId = await insertCompetitionPhase(
        ctx,
        competitionId,
        "Setup",
        "a"
      )
      const blockedId = await insertSeedTask(ctx, {
        name: "Blocked task",
        parent: { type: "phases", id: phaseId },
        order: "a",
      })
      const blockingId = await insertSeedTask(ctx, {
        name: "Blocking task",
        parent: { type: "phases", id: phaseId },
        order: "b",
      })

      return { blockedId, blockingId }
    })

    const edgeId = await actor.mutation(
      api.tasks.blockers.mutations.addBlocker,
      {
        blockedTaskId: blockedId,
        blockingTaskId: blockingId,
      }
    )

    await expect(
      actor.mutation(api.tasks.blockers.mutations.addBlocker, {
        blockedTaskId: blockedId,
        blockingTaskId: blockingId,
      })
    ).resolves.toBe(edgeId)

    await expect(
      actor.mutation(api.tasks.blockers.mutations.addBlocker, {
        blockedTaskId: blockedId,
        blockingTaskId: blockedId,
      })
    ).rejects.toThrow("A task cannot block itself")
  })

  test.each(["incoming", "outgoing"] as const)(
    "limits %s dependencies without blocking retries",
    async (direction) => {
      const t = convexTest(schema, modules)
      const { client } = await withVolunteerTestClient(t)
      const { last, extra } = await t.run(async (ctx) => {
        const phaseId = await insertCompetitionPhase(
          ctx,
          await insertBlankCompetition(ctx),
          "Plan",
          "a"
        )
        const parent = { type: "phases", id: phaseId } as const
        const hub = await insertSeedTask(ctx, { parent, order: "a" })
        async function edge(order: string) {
          const leaf = await insertSeedTask(ctx, { parent, order })
          return direction === "incoming"
            ? { blockedTaskId: hub, blockingTaskId: leaf }
            : { blockedTaskId: leaf, blockingTaskId: hub }
        }
        for (let i = 0; i < 49; i++) {
          await insertSeedBlocker(ctx, await edge(String(i)))
        }
        return { last: await edge("b"), extra: await edge("c") }
      })
      const add = api.tasks.blockers.mutations.addBlocker
      const id = await client.mutation(add, last)
      await expect(client.mutation(add, last)).resolves.toBe(id)
      await expect(client.mutation(add, extra)).rejects.toThrow("at most 50")
      expect(
        await t.run((ctx) => ctx.db.query("taskBlockers").collect())
      ).toHaveLength(50)
    }
  )

  test("removeBlocker deletes the edge", async () => {
    const t = convexTest(schema, modules)
    const { client: actor } = await withVolunteerTestClient(t)
    const { blockedId, blockingId } = await t.run(async (ctx) => {
      const competitionId = await insertBlankCompetition(ctx)
      const phaseId = await insertCompetitionPhase(
        ctx,
        competitionId,
        "Setup",
        "a"
      )
      const blockedId = await insertSeedTask(ctx, {
        name: "Blocked task",
        parent: { type: "phases", id: phaseId },
        order: "a",
      })
      const blockingId = await insertSeedTask(ctx, {
        name: "Blocking task",
        parent: { type: "phases", id: phaseId },
        order: "b",
      })

      return { blockedId, blockingId }
    })

    const edgeId = await actor.mutation(
      api.tasks.blockers.mutations.addBlocker,
      {
        blockedTaskId: blockedId,
        blockingTaskId: blockingId,
      }
    )

    await actor.mutation(api.tasks.blockers.mutations.removeBlocker, {
      id: edgeId,
    })

    const blockers = (
      await actor.query(api.tasks.queries.getRelatedWork, {
        id: blockedId,
        today: TEST_TODAY,
      })
    ).blockers

    expect(blockers).toEqual({
      blockingMe: [],
      blockedByMe: [],
    })
  })

  test("related work returns both directions hydrated", async () => {
    const t = convexTest(schema, modules)
    const { client: actor } = await withVolunteerTestClient(t)
    const { blockedId, blockingId } = await t.run(async (ctx) => {
      const competitionId = await insertBlankCompetition(ctx)
      const phaseId = await insertCompetitionPhase(
        ctx,
        competitionId,
        "Setup",
        "a"
      )
      const blockedId = await insertSeedTask(ctx, {
        name: "Blocked task",
        parent: { type: "phases", id: phaseId },
        order: "a",
        status: "to-do",
      })
      const blockingId = await insertSeedTask(ctx, {
        name: "Blocking task",
        parent: { type: "phases", id: phaseId },
        order: "b",
        status: "in-progress",
      })

      return { blockedId, blockingId }
    })

    await actor.mutation(api.tasks.blockers.mutations.addBlocker, {
      blockedTaskId: blockedId,
      blockingTaskId: blockingId,
    })

    const blockers = (
      await actor.query(api.tasks.queries.getRelatedWork, {
        id: blockedId,
        today: TEST_TODAY,
      })
    ).blockers

    expect(blockers.blockingMe).toHaveLength(1)
    expect(blockers.blockingMe[0]?.task).toMatchObject({
      _id: blockingId,
      name: "Blocking task",
      effectiveStatus: "in-progress",
    })

    const reverse = (
      await actor.query(api.tasks.queries.getRelatedWork, {
        id: blockingId,
        today: TEST_TODAY,
      })
    ).blockers

    expect(reverse.blockedByMe).toHaveLength(1)
    expect(reverse.blockedByMe[0]?.task._id).toBe(blockedId)
  })

  test("related work hides completed blocking tasks but keeps the edge", async () => {
    const t = convexTest(schema, modules)
    const { client: actor } = await withVolunteerTestClient(t)
    const { blockedId, blockingId } = await t.run(async (ctx) => {
      const competitionId = await insertBlankCompetition(ctx)
      const phaseId = await insertCompetitionPhase(
        ctx,
        competitionId,
        "Setup",
        "a"
      )
      const blockedId = await insertSeedTask(ctx, {
        name: "Blocked task",
        parent: { type: "phases", id: phaseId },
        order: "a",
        status: "to-do",
      })
      const blockingId = await insertSeedTask(ctx, {
        name: "Blocking task",
        parent: { type: "phases", id: phaseId },
        order: "b",
        status: "in-progress",
      })

      await insertSeedBlocker(ctx, {
        blockedTaskId: blockedId,
        blockingTaskId: blockingId,
      })

      return { blockedId, blockingId }
    })

    const beforeDone = (
      await actor.query(api.tasks.queries.getRelatedWork, {
        id: blockedId,
        today: TEST_TODAY,
      })
    ).blockers
    expect(beforeDone.blockingMe).toHaveLength(1)

    await t.run(async (ctx) => {
      await ctx.db.patch("tasks", blockingId, {
        status: "done",
        statusIntent: { type: "manual", status: "done" },
      })
    })

    const afterDone = (
      await actor.query(api.tasks.queries.getRelatedWork, {
        id: blockedId,
        today: TEST_TODAY,
      })
    ).blockers
    expect(afterDone.blockingMe).toEqual([])

    const edgeCount = await t.run(async (ctx) => {
      const edges = await ctx.db
        .query("taskBlockers")
        .withIndex("by_blockedTaskId_and_blockingTaskId", (q) =>
          q.eq("blockedTaskId", blockedId)
        )
        .collect()
      return edges.length
    })
    expect(edgeCount).toBe(1)
  })

  test("listPotentialBlockers excludes self and linked tasks", async () => {
    const t = convexTest(schema, modules)
    const { client: actor } = await withVolunteerTestClient(t)
    const { blockedId, blockingId, otherId } = await t.run(async (ctx) => {
      const competitionId = await insertBlankCompetition(ctx)
      const phaseId = await insertCompetitionPhase(
        ctx,
        competitionId,
        "Setup",
        "a"
      )
      const blockedId = await insertSeedTask(ctx, {
        name: "Blocked task",
        parent: { type: "phases", id: phaseId },
        order: "a",
      })
      const blockingId = await insertSeedTask(ctx, {
        name: "Blocking task",
        parent: { type: "phases", id: phaseId },
        order: "b",
      })
      const otherId = await insertSeedTask(ctx, {
        name: "Other task",
        parent: { type: "phases", id: phaseId },
        order: "c",
      })

      return { blockedId, blockingId, otherId }
    })

    await actor.mutation(api.tasks.blockers.mutations.addBlocker, {
      blockedTaskId: blockedId,
      blockingTaskId: blockingId,
    })

    const potential = await actor.query(
      api.tasks.blockers.queries.listPotentialBlockers,
      { taskId: blockedId }
    )

    expect(potential.map((task) => task._id)).toEqual([otherId])
  })

  test("subtask view rows include only open blockers", async () => {
    const t = convexTest(schema, modules)
    const { client: actor } = await withVolunteerTestClient(t)
    const { parentId, childId, blockingId } = await t.run(async (ctx) => {
      const competitionId = await insertBlankCompetition(ctx)
      const phaseId = await insertCompetitionPhase(
        ctx,
        competitionId,
        "Setup",
        "a"
      )
      const parentId = await insertSeedTask(ctx, {
        name: "Parent task",
        parent: { type: "phases", id: phaseId },
        order: "a",
      })
      const childId = await insertSeedTask(ctx, {
        name: "Child task",
        parent: { type: "tasks", id: parentId },
        order: "a",
      })
      const blockingId = await insertSeedTask(ctx, {
        name: "Blocking task",
        parent: { type: "phases", id: phaseId },
        order: "b",
        status: "in-progress",
      })

      await insertSeedBlocker(ctx, {
        blockedTaskId: childId,
        blockingTaskId: blockingId,
      })

      return { parentId, childId, blockingId }
    })

    const initial = await readStandardSubtasks(actor, parentId, TEST_TODAY)

    const childRow = initial.sections[0]?.rows.find(
      (row) => row.task._id === childId
    )
    expect(childRow?.openBlockers).toEqual(["Blocking task"])

    await t.run(async (ctx) => {
      await ctx.db.patch("tasks", blockingId, {
        status: "done",
        statusIntent: { type: "manual", status: "done" },
      })
    })

    const afterDone = await readStandardSubtasks(actor, parentId, TEST_TODAY)

    const updatedRow = afterDone.sections[0]?.rows.find(
      (row) => row.task._id === childId
    )
    expect(updatedRow?.openBlockers).toEqual([])
  })

  test("listPotentialBlockers excludes terminal-complete tasks", async () => {
    const t = convexTest(schema, modules)
    const { client: actor } = await withVolunteerTestClient(t)
    const { blockedId, openId } = await t.run(async (ctx) => {
      const competitionId = await insertBlankCompetition(ctx)
      const phaseId = await insertCompetitionPhase(
        ctx,
        competitionId,
        "Setup",
        "a"
      )
      const blockedId = await insertSeedTask(ctx, {
        name: "Blocked task",
        parent: { type: "phases", id: phaseId },
        order: "a",
      })
      await insertSeedTask(ctx, {
        name: "Done task",
        parent: { type: "phases", id: phaseId },
        order: "b",
        status: "done",
      })
      const openId = await insertSeedTask(ctx, {
        name: "Open task",
        parent: { type: "phases", id: phaseId },
        order: "c",
        status: "to-do",
      })

      return { blockedId, openId }
    })

    const potential = await actor.query(
      api.tasks.blockers.queries.listPotentialBlockers,
      { taskId: blockedId }
    )

    expect(potential.map((task) => task._id)).toEqual([openId])
  })

  test("closed blockers are omitted when other blockers are open", async () => {
    const t = convexTest(schema, modules)
    const { client: actor } = await withVolunteerTestClient(t)
    const { parentId, childId } = await t.run(async (ctx) => {
      const competitionId = await insertBlankCompetition(ctx)
      const phaseId = await insertCompetitionPhase(
        ctx,
        competitionId,
        "Setup",
        "a"
      )
      const parentId = await insertSeedTask(ctx, {
        name: "Parent task",
        parent: { type: "phases", id: phaseId },
        order: "a",
      })
      const childId = await insertSeedTask(ctx, {
        name: "Child task",
        parent: { type: "tasks", id: parentId },
        order: "a",
      })
      const doneBlockerId = await insertSeedTask(ctx, {
        name: "Done blocker",
        parent: { type: "phases", id: phaseId },
        order: "b",
        status: "done",
      })
      const openBlockerId = await insertSeedTask(ctx, {
        name: "Open blocker",
        parent: { type: "phases", id: phaseId },
        order: "c",
        status: "in-progress",
      })

      await Promise.all([
        insertSeedBlocker(ctx, {
          blockedTaskId: childId,
          blockingTaskId: doneBlockerId,
        }),
        insertSeedBlocker(ctx, {
          blockedTaskId: childId,
          blockingTaskId: openBlockerId,
        }),
      ])

      return { parentId, childId }
    })

    const view = await readStandardSubtasks(actor, parentId, TEST_TODAY)

    const childRow = view.sections[0]?.rows.find(
      (row) => row.task._id === childId
    )
    expect(childRow?.openBlockers).toEqual(["Open blocker"])
  })

  test("deriveTaskRootContextFromParent copies root from task parent", async () => {
    const t = convexTest(schema, modules)

    const root = await t.run(async (ctx) => {
      const competitionId = await insertBlankCompetition(ctx)
      const phaseId = await insertCompetitionPhase(
        ctx,
        competitionId,
        "Setup",
        "a"
      )
      const taskA = await insertSeedTask(ctx, {
        name: "Task A",
        parent: { type: "phases", id: phaseId },
        order: "a",
      })
      const taskB = await insertSeedTask(ctx, {
        name: "Task B",
        parent: { type: "tasks", id: taskA },
        order: "a",
      })

      return await deriveTaskRootContextFromParent(ctx, {
        type: "tasks",
        id: taskB,
      })
    })

    expect(root.root.type).toBe("competitions")
    expect(root.rootPhase.type).toBe("phases")
  })

  test("project tasks can block each other within the same project", async () => {
    const t = convexTest(schema, modules)
    const { client: actor } = await withVolunteerTestClient(t)
    const { blockedId, blockingId, otherId } = await t.run(async (ctx) => {
      const projectId = await insertBlankProject(ctx)
      const phaseId = await insertProjectPhase(ctx, projectId, "Setup", "a")
      const blockedId = await insertSeedTask(ctx, {
        name: "Blocked task",
        parent: { type: "phases", id: phaseId },
        order: "a",
      })
      const blockingId = await insertSeedTask(ctx, {
        name: "Blocking task",
        parent: { type: "phases", id: phaseId },
        order: "b",
      })
      const otherId = await insertSeedTask(ctx, {
        name: "Other task",
        parent: { type: "phases", id: phaseId },
        order: "c",
      })

      return { blockedId, blockingId, otherId }
    })

    await actor.mutation(api.tasks.blockers.mutations.addBlocker, {
      blockedTaskId: blockedId,
      blockingTaskId: blockingId,
    })

    const potential = await actor.query(
      api.tasks.blockers.queries.listPotentialBlockers,
      { taskId: blockedId }
    )

    expect(potential.map((task) => task._id)).toEqual([otherId])
  })

  test("addBlocker rejects tasks from different roots", async () => {
    const t = convexTest(schema, modules)
    const { client: actor } = await withVolunteerTestClient(t)
    const { competitionTaskId, projectTaskId } = await t.run(async (ctx) => {
      const competitionId = await insertBlankCompetition(ctx)
      const competitionPhaseId = await insertCompetitionPhase(
        ctx,
        competitionId,
        "Setup",
        "a"
      )
      const competitionTaskId = await insertSeedTask(ctx, {
        name: "Competition task",
        parent: { type: "phases", id: competitionPhaseId },
        order: "a",
      })

      const projectId = await insertBlankProject(ctx)
      const projectPhaseId = await insertProjectPhase(
        ctx,
        projectId,
        "Setup",
        "a"
      )
      const projectTaskId = await insertSeedTask(ctx, {
        name: "Project task",
        parent: { type: "phases", id: projectPhaseId },
        order: "a",
      })

      return { competitionTaskId, projectTaskId }
    })

    await expect(
      actor.mutation(api.tasks.blockers.mutations.addBlocker, {
        blockedTaskId: competitionTaskId,
        blockingTaskId: projectTaskId,
      })
    ).rejects.toThrow("Blockers must belong to the same competition or project")
  })

  test("board filters distinguish blocked tasks from blocking tasks", async () => {
    const t = convexTest(schema, modules)
    const { client: actor } = await withVolunteerTestClient(t)
    const { blockedChildId, blockingTaskId } = await t.run(async (ctx) => {
      const competitionId = await insertBlankCompetition(ctx)
      const phaseId = await insertCompetitionPhase(
        ctx,
        competitionId,
        "Setup",
        "a"
      )
      const parentId = await insertSeedTask(ctx, {
        name: "Parent task",
        parent: { type: "phases", id: phaseId },
        order: "a",
      })
      const blockedChildId = await insertSeedTask(ctx, {
        name: "Blocked child",
        parent: { type: "tasks", id: parentId },
        order: "a",
        status: "to-do",
      })
      const blockingTaskId = await insertSeedTask(ctx, {
        name: "Blocking task",
        parent: { type: "tasks", id: parentId },
        order: "b",
        status: "in-progress",
      })

      await insertSeedBlocker(ctx, {
        blockedTaskId: blockedChildId,
        blockingTaskId,
      })

      return { blockedChildId, blockingTaskId }
    })

    const rows = await actor.query(api.tasks.board.listForBoard, {})
    expect(
      rows.find((row) => row.task._id === blockedChildId)?.dependencyStatuses
    ).toEqual(["blocked"])
    expect(
      rows.find((row) => row.task._id === blockingTaskId)?.dependencyStatuses
    ).toEqual(["blocking"])
  })

  test("dependencyStatuses returns both blocked and blocking for a task in both roles", async () => {
    const t = convexTest(schema, modules)
    const { client: actor } = await withVolunteerTestClient(t)
    const middleId = await t.run(async (ctx) => {
      const competitionId = await insertBlankCompetition(ctx)
      const phaseId = await insertCompetitionPhase(
        ctx,
        competitionId,
        "Setup",
        "a"
      )
      const parentId = await insertSeedTask(ctx, {
        name: "Parent task",
        parent: { type: "phases", id: phaseId },
        order: "a",
      })
      const upstreamId = await insertSeedTask(ctx, {
        name: "Upstream task",
        parent: { type: "tasks", id: parentId },
        order: "a",
        status: "in-progress",
      })
      const middleId = await insertSeedTask(ctx, {
        name: "Middle task",
        parent: { type: "tasks", id: parentId },
        order: "b",
        status: "to-do",
      })
      const downstreamId = await insertSeedTask(ctx, {
        name: "Downstream task",
        parent: { type: "tasks", id: parentId },
        order: "c",
        status: "to-do",
      })

      await Promise.all([
        insertSeedBlocker(ctx, {
          blockedTaskId: middleId,
          blockingTaskId: upstreamId,
        }),
        insertSeedBlocker(ctx, {
          blockedTaskId: downstreamId,
          blockingTaskId: middleId,
        }),
      ])

      return middleId
    })

    const rows = await actor.query(api.tasks.board.listForBoard, {})
    expect(
      rows.find((row) => row.task._id === middleId)?.dependencyStatuses
    ).toEqual(["blocked", "blocking"])
  })
})
