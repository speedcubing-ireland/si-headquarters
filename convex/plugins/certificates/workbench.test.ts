import { convexTest } from "convex-test"
import { describe, expect, test } from "vitest"
import { api, internal } from "@/convex/_generated/api"
import type { MutationCtx } from "@/convex/_generated/server"
import schema from "@/convex/schema"
import { modules } from "@/convex/test.setup"
import { installFakeConvexTimers } from "@/convex/testing/fakeConvexTimers.testSupport"
import {
  insertBlankCompetition,
  insertCompetitionPhase,
  insertBlankProject,
  insertProjectPhase,
  insertSeedTask,
  seedVolunteerTestUser,
  insertTestUser,
} from "@/convex/testHelpers"
import { CERTIFICATE_TASK_KEYS as keys } from "@/convex/templates/registry"

installFakeConvexTimers()
const { getBatch, list } = api.plugins.certificates.queries
const name = "Order podium certificates · January print run"
const { planBatch, editBatch, completeBatch, recordOrder, generate } =
  api.plugins.certificates.mutations
const { setAttached } = api.workbenches.mutations
const purchase = { supplier: "  Printer  ", reference: " A42 " }

async function competition(ctx: MutationCtx, dueDate: string) {
  const competitionId = await insertBlankCompetition(ctx)
  const phaseId = await insertCompetitionPhase(ctx, competitionId, "Setup", "a")
  const flowId = await insertSeedTask(ctx, {
    parent: { type: "phases", id: phaseId },
    order: "a",
    kind: "flow",
    templateKey: keys.flow,
  })
  const parent = { type: "tasks", id: flowId } as const
  const designId = await insertSeedTask(ctx, {
    parent,
    order: "a",
    templateKey: keys.design,
    name: "Renamed artwork",
    integrationIds: ["canva.certificates"],
  })
  const orderId = await insertSeedTask(ctx, {
    parent,
    order: "b",
    templateKey: keys.order,
    dueDate,
  })
  return { competitionId, flowId, designId, orderId }
}

async function setup() {
  const t = convexTest({ schema, modules, transactionLimits: true })
  const seed = await t.run(async (ctx) => {
    const lead = await seedVolunteerTestUser(ctx)
    const projectId = await insertBlankProject(ctx)
    const phaseId = await insertProjectPhase(ctx, projectId, "Printing", "a")
    await ctx.db.patch("projects", projectId, { leadUserId: lead, phaseId })
    const a = await competition(ctx, "2027-03-15")
    const b = await competition(ctx, "2027-02-20")
    return { projectId, phaseId, lead, a, b }
  })
  const { projectId, lead, a, b } = seed
  const client = t.withIdentity({ subject: lead })
  const attach = { projectId, id: "certificates", attached: true } as const
  await client.mutation(setAttached, attach)
  const args = { projectId, paginationOpts: { numItems: 30, cursor: null } }
  const batch = { projectId, items: [a, b] }
  const rows = async () => (await client.query(list, args)).page
  const ready = async (item: typeof a) => {
    await client.mutation(api.tasks.mutations.setTaskStatus, {
      id: item.flowId,
      status: "auto",
    })
    await client.mutation(api.tasks.mutations.setTaskStatus, {
      id: item.designId,
      status: "done",
    })
  }
  return { t, client, ...seed, attach, args, batch, rows, ready }
}

describe("certificate workbench", () => {
  test("attachment is idempotent and grants no project or competition privileges", async () => {
    const { t, client, attach, projectId, args, batch, rows, a } = await setup()
    await client.mutation(setAttached, attach)
    expect(
      (await client.query(api.projects.queries.getPageRoot, { id: projectId }))
        ?.workbenches
    ).toEqual(["certificates"])
    expect(await rows()).toHaveLength(2)
    const viewer = t.withIdentity({
      subject: await t.run((ctx) => seedVolunteerTestUser(ctx)),
    })
    await expect(
      viewer.mutation(setAttached, { ...attach, attached: false })
    ).rejects.toThrow()
    await expect(viewer.mutation(generate, batch)).rejects.toThrow()
    const user = await t.run((ctx) => insertTestUser(ctx))
    const restricted = t.withIdentity({ subject: user })
    await expect(restricted.query(list, args)).rejects.toThrow()
    await t.run(async (ctx) => {
      await ctx.db.insert("projectMembers", {
        projectId,
        member: { type: "users", id: user },
      })
      await ctx.db.patch("competitions", a.competitionId, {
        people: { compLead: user, leadDelegate: null, organisers: [] },
      })
    })
    expect(
      (await restricted.query(list, args)).page.map((row) => row.flowId)
    ).toEqual([a.flowId])
    await expect(restricted.mutation(generate, batch)).rejects.toThrow()
    expect(
      (await rows()).every((row) => row.details?.canGenerate === true)
    ).toBe(true)
  })

  test("renamed tasks work, missing steps are flagged and dead competitions are excluded", async () => {
    const { t, rows, a, b, client, batch } = await setup()
    expect(
      (await rows()).find((row) => row.flowId === a.flowId)?.details?.designId
    ).toBe(a.designId)
    await t.run(async (ctx) => {
      await ctx.db.patch("competitions", a.competitionId, {
        cancelledAt: Date.now(),
      })
      await ctx.db.patch("tasks", b.designId, { templateKey: undefined })
    })
    expect(await rows()).toMatchObject([{ flowId: b.flowId, details: null }])
    await expect(client.mutation(generate, batch)).rejects.toThrow()
    await t.run(async (ctx) => {
      const phaseId = await insertCompetitionPhase(
        ctx,
        b.competitionId,
        "Renamed",
        "b",
        "gray",
        "completed"
      )
      await ctx.db.patch("competitions", b.competitionId, { phaseId })
    })
    expect(await rows()).toEqual([])
  })

  test("queues existing integrations once, leaving design and approval to people", async () => {
    const { client, rows, batch } = await setup()
    await client.mutation(generate, batch)
    const data = await rows()
    expect(data.map((row) => row.details?.canva?.status)).toEqual([
      "running",
      "running",
    ])
    expect(data[0].details?.designStatus).toBe("backlog")
    await expect(client.mutation(generate, batch)).rejects.toThrow()
    await expect(
      client.mutation(generate, {
        ...batch,
        items: [batch.items[0], batch.items[0]],
      })
    ).rejects.toThrow()
  })

  test("plans once and records a combined purchase only after the actual review", async () => {
    const { t, client, batch, phaseId, ready, a, b, rows, lead, attach } =
      await setup()
    const plan = { ...batch, phaseId, name, assigneeId: lead }
    const id = await client.mutation(planBatch, plan)
    await expect(client.mutation(planBatch, plan)).rejects.toThrow()
    const task = () => t.run((ctx) => ctx.db.get("tasks", id))
    expect(await task()).toMatchObject({
      rootPhase: { id: phaseId },
      name,
      assigneeIds: [lead],
      status: "to-do",
      dueDate: "2027-02-20",
    })
    await ready(a)
    const review = {
      taskId: b.designId,
      reviewer: { type: "users", id: lead },
    } as const
    await client.mutation(api.tasks.reviews.mutations.addReviewer, review)
    await client.mutation(api.tasks.mutations.setTaskStatus, {
      id: b.flowId,
      status: "auto",
    })
    await client.mutation(api.tasks.mutations.setTaskStatus, {
      id: b.designId,
      status: "awaiting-review",
    })
    const order = { ...batch, ...purchase, batchTaskId: id }
    await expect(client.mutation(recordOrder, order)).rejects.toThrow()
    expect(
      (await rows()).find((row) => row.flowId === a.flowId)?.details
        ?.orderStatus
    ).toBe("to-do")
    await client.mutation(api.tasks.reviews.mutations.approveReviewer, review)
    await client.mutation(recordOrder, order)
    expect((await task())?.status).toBe("done")
    const [first, second] = await rows()
    expect(first.details?.purchase).toMatchObject({
      supplier: "Printer",
      reference: "A42",
      recorded: { by: lead },
    })
    expect(second.details?.purchase).toEqual(first.details?.purchase)
    expect(second.details?.orderStatus).toBe("done")
    await expect(client.mutation(recordOrder, order)).rejects.toThrow()
    await client.mutation(setAttached, { ...attach, attached: false })
    expect(await rows()).toEqual([])
    await expect(client.mutation(planBatch, plan)).rejects.toThrow()
    await client.mutation(setAttached, attach)
    expect(await rows()).toEqual([first, second])
    await client.mutation(api.tasks.mutations.reopenTask, { id: a.orderId })
    expect(
      (await rows()).find((row) => row.flowId === a.flowId)?.details?.purchase
    ).toBeNull()
    await client.mutation(api.tasks.mutations.setTaskStatus, {
      id: a.orderId,
      status: "done",
    })
    expect(
      (await rows()).find((row) => row.flowId === a.flowId)?.details
    ).toMatchObject({
      orderRecorded: false,
      purchase: null,
      previousPurchase: { supplier: "Printer", reference: "A42" },
    })
  })

  test("completing and reopening the task restores the batch without inventing a purchase", async () => {
    const { t, client, batch, projectId, phaseId, rows } = await setup()
    const id = await client.mutation(planBatch, { ...batch, phaseId, name })
    const task = await t.run((ctx) => ctx.db.get("tasks", id))
    expect(task?.description).toContain(
      `/projects/${projectId}?workbenchTask=${id}`
    )
    await client.mutation(api.tasks.mutations.setTaskStatus, {
      id,
      status: "done",
    })
    expect(
      (await rows()).every(
        (row) => row.details?.batch === null && !row.details.orderRecorded
      )
    ).toBe(true)
    await client.mutation(api.tasks.mutations.reopenTask, { id })
    expect(
      (await rows()).every(
        (row) => row.details?.batch?.id === id && !row.details.canPlan
      )
    ).toBe(true)
    expect(
      await client.query(getBatch, { projectId, batchTaskId: id })
    ).toMatchObject({ active: true })
  })

  test("completes the batch and its order tasks together once all designs are approved", async () => {
    const { t, client, projectId, phaseId, lead, batch, ready, a, b, rows } =
      await setup()
    const batchTaskId = await client.mutation(planBatch, {
      ...batch,
      phaseId,
      name,
    })
    const args = { projectId, batchTaskId }
    const orderIds = [a.orderId, b.orderId]
    await ready(a)
    expect(await client.query(getBatch, args)).toMatchObject({
      completion: {
        ready: false,
        blockers: [{ flowId: b.flowId, reason: "Design incomplete" }],
      },
    })
    await expect(
      client.mutation(completeBatch, { ...args, orderIds })
    ).rejects.toThrow("Design incomplete")

    const review = {
      taskId: b.designId,
      reviewer: { type: "users", id: lead },
    } as const
    await client.mutation(api.tasks.reviews.mutations.addReviewer, review)
    await client.mutation(api.tasks.mutations.setTaskStatus, {
      id: b.flowId,
      status: "auto",
    })
    await client.mutation(api.tasks.mutations.setTaskStatus, {
      id: b.designId,
      status: "awaiting-review",
    })
    expect(await client.query(getBatch, args)).toMatchObject({
      completion: {
        ready: false,
        blockers: [{ flowId: b.flowId, reason: "Awaiting design approval" }],
      },
    })
    await expect(
      client.mutation(completeBatch, { ...args, orderIds })
    ).rejects.toThrow("Awaiting design approval")
    expect(
      (await rows()).find((row) => row.flowId === a.flowId)?.details
        ?.orderStatus
    ).toBe("to-do")
    await client.mutation(api.tasks.reviews.mutations.approveReviewer, review)

    const batchReview = { ...review, taskId: batchTaskId }
    await client.mutation(api.tasks.reviews.mutations.addReviewer, batchReview)
    await expect(
      client.mutation(completeBatch, { ...args, orderIds })
    ).rejects.toThrow("The batch task is blocked")
    expect((await rows()).map((row) => row.details?.orderStatus)).toEqual([
      "to-do",
      "to-do",
    ])
    await client.mutation(
      api.tasks.reviews.mutations.removeReviewer,
      batchReview
    )

    await expect(
      client.mutation(completeBatch, { ...args, orderIds: [a.orderId] })
    ).rejects.toThrow("batch has changed")
    await client.mutation(completeBatch, { ...args, orderIds })
    expect(
      await t.run((ctx) => ctx.db.get("tasks", batchTaskId))
    ).toMatchObject({ status: "done" })
    for (const row of await rows()) {
      expect(row.details).toMatchObject({
        orderStatus: "done",
        batch: null,
        purchase: null,
      })
    }
  })

  test("leaves already completed and cancelled order tasks in their current states", async () => {
    const { t, client, projectId, phaseId, batch, ready, a, b } = await setup()
    const batchTaskId = await client.mutation(planBatch, {
      ...batch,
      phaseId,
      name,
    })
    await ready(a)
    await client.mutation(api.tasks.mutations.setTaskStatus, {
      id: a.orderId,
      status: "done",
    })
    await ready(b)
    await client.mutation(api.tasks.mutations.setTaskStatus, {
      id: b.orderId,
      status: "cancelled",
    })
    const orderIds = [a.orderId, b.orderId]
    await client.mutation(completeBatch, { projectId, batchTaskId, orderIds })
    const statuses = await t.run((ctx) =>
      Promise.all(
        [...orderIds, batchTaskId].map(
          async (id) => (await ctx.db.get("tasks", id))?.status
        )
      )
    )
    expect(statuses).toEqual(["done", "cancelled", "done"])
  })

  test("reopening a task never takes a competition from its replacement batch", async () => {
    const { client, batch, phaseId, a, b, rows } = await setup()
    const id = await client.mutation(planBatch, { ...batch, phaseId, name })
    await client.mutation(api.tasks.mutations.setTaskStatus, {
      id,
      status: "done",
    })
    const replacement = await client.mutation(planBatch, {
      ...batch,
      items: [a],
      phaseId,
      name,
    })
    await client.mutation(api.tasks.mutations.reopenTask, { id })
    const data = await rows()
    expect(
      data.find((row) => row.flowId === a.flowId)?.details?.batch?.id
    ).toBe(replacement)
    expect(
      data.find((row) => row.flowId === b.flowId)?.details?.batch?.id
    ).toBe(id)
  })

  test("membership edits keep the original task and artwork, reject stale edits and protect receipts", async () => {
    const { t, client, batch, projectId, phaseId, lead, a, b, ready, rows } =
      await setup()
    const batchTaskId = await client.mutation(planBatch, {
      ...batch,
      phaseId,
      name,
      assigneeId: lead,
    })
    const original = await t.run((ctx) => ctx.db.get("tasks", batchTaskId))
    await client.mutation(api.plugins.certificates.mutations.setPdfPage, {
      projectId,
      item: b,
      pageNumber: 2,
      pageId: "second",
    })
    const removeB = {
      projectId,
      batchTaskId,
      previousOrderIds: [a.orderId, b.orderId],
      items: [a],
    }
    await client.mutation(editBatch, removeB)
    const details = async () =>
      (await rows()).find((row) => row.flowId === b.flowId)?.details
    expect(await details()).toMatchObject({
      batch: null,
      canPlan: true,
      pdfPageId: "second",
    })
    await expect(client.mutation(editBatch, removeB)).rejects.toThrow(
      "batch changed"
    )
    await client.mutation(editBatch, {
      ...batch,
      batchTaskId,
      previousOrderIds: [a.orderId],
    })
    expect(await details()).toMatchObject({
      batch: { id: batchTaskId },
      pdfPageId: "second",
    })
    expect(await t.run((ctx) => ctx.db.get("tasks", batchTaskId))).toEqual(
      original
    )
    await ready(b)
    await client.mutation(recordOrder, {
      ...purchase,
      projectId,
      batchTaskId,
      items: [b],
    })
    await expect(client.mutation(editBatch, removeB)).rejects.toThrow(
      "Completed orders"
    )
    expect(await details()).toMatchObject({
      batch: { id: batchTaskId },
      purchase: { reference: "A42" },
    })
  })

  test("rejects foreign phases, keeps partial plans open and releases cancelled plans", async () => {
    const { t, client, batch, phaseId, ready, a, b, rows } = await setup()
    const foreign = await t.run(async (ctx) =>
      insertProjectPhase(ctx, await insertBlankProject(ctx), "Other", "a")
    )
    await expect(
      client.mutation(planBatch, { ...batch, phaseId: foreign, name })
    ).rejects.toThrow()
    const id = await client.mutation(planBatch, { ...batch, phaseId, name })
    await ready(a)
    await expect(
      client.mutation(recordOrder, { ...batch, items: [a], ...purchase })
    ).rejects.toThrow("The print batch has changed")
    await client.mutation(recordOrder, {
      batchTaskId: id,
      ...batch,
      items: [a],
      ...purchase,
    })
    expect((await t.run((ctx) => ctx.db.get("tasks", id)))?.status).toBe(
      "to-do"
    )
    await client.mutation(api.tasks.mutations.setTaskStatus, {
      id,
      status: "cancelled",
    })
    expect(
      (await rows()).find((row) => row.flowId === b.flowId)?.details?.canPlan
    ).toBe(true)
    await client.mutation(api.tasks.mutations.reopenTask, { id })
    expect(
      (await rows()).find((row) => row.flowId === b.flowId)?.details?.canPlan
    ).toBe(true)
    await client.mutation(api.tasks.mutations.deleteTask, { id: a.flowId })
    expect(
      await t.run((ctx) =>
        ctx.db
          .query("taskWorkbenchData")
          .withIndex("by_taskId", (q) => q.eq("taskId", a.orderId))
          .first()
      )
    ).toBeNull()
  })

  test("a detached project cannot keep another workbench locked", async () => {
    const { t, client, lead, attach, batch, args, phaseId } = await setup()
    const other = await t.run(async (ctx) => {
      const id = await insertBlankProject(ctx)
      await ctx.db.patch("projects", id, { leadUserId: lead })
      return id
    })
    await client.mutation(setAttached, { ...attach, projectId: other })
    const data = async () =>
      (await client.query(list, { ...args, projectId: other })).page[0].details
    await client.mutation(planBatch, { ...batch, phaseId, name })
    expect(await data()).toMatchObject({
      batch: null,
      otherProject: true,
      canPlan: false,
    })
    await client.mutation(setAttached, { ...attach, attached: false })
    expect(await data()).toMatchObject({
      batch: null,
      otherProject: false,
      canPlan: true,
    })
    await client.mutation(setAttached, attach)
    expect(await data()).toMatchObject({
      batch: null,
      otherProject: false,
      canPlan: true,
    })
  })

  test("an old batch confirmation cannot record an order under its replacement", async () => {
    const { client, batch, phaseId, ready, a, b, rows } = await setup()
    const plan = { ...batch, phaseId, name }
    const original = await client.mutation(planBatch, plan)
    await ready(a)
    await ready(b)
    await client.mutation(api.tasks.mutations.setTaskStatus, {
      id: original,
      status: "cancelled",
    })
    const replacement = await client.mutation(planBatch, {
      ...plan,
      name: "Order podium certificates · replacement",
    })
    const order = { ...batch, ...purchase }
    await expect(
      client.mutation(recordOrder, { ...order, batchTaskId: original })
    ).rejects.toThrow("The print batch has changed")
    expect(
      (await rows()).every((row) => row.details?.orderRecorded === false)
    ).toBe(true)
    await expect(
      client.mutation(recordOrder, { ...order, batchTaskId: replacement })
    ).resolves.toEqual({ openBatchTaskIds: [] })
  })

  test("withdrawn approval blocks the entire order even after selection", async () => {
    const { client, ready, a, b, batch, rows, lead } = await setup()
    await ready(a)
    await ready(b)
    expect((await rows()).every((row) => row.details?.canOrder === true)).toBe(
      true
    )
    await client.mutation(api.tasks.reviews.mutations.addReviewer, {
      taskId: b.designId,
      reviewer: { type: "users", id: lead },
    })
    await expect(
      client.mutation(recordOrder, { ...batch, ...purchase })
    ).rejects.toThrow()
    expect(
      (await rows()).every((row) => row.details?.orderStatus !== "done")
    ).toBe(true)
  })

  test("cancelled competitions drop out of a plan and project reviewers still have a say", async () => {
    const { t, client, phaseId, batch, ready, lead, a, b } = await setup()
    const taskId = await client.mutation(planBatch, { ...batch, phaseId, name })
    await client.mutation(api.tasks.reviews.mutations.addReviewer, {
      taskId,
      reviewer: { type: "users", id: lead },
    })
    await ready(a)
    await t.run((ctx) =>
      ctx.db.patch("competitions", b.competitionId, { cancelledAt: Date.now() })
    )
    await client.mutation(recordOrder, {
      batchTaskId: taskId,
      ...batch,
      items: [a],
      ...purchase,
    })
    expect((await t.run((ctx) => ctx.db.get("tasks", taskId)))?.status).toBe(
      "awaiting-review"
    )
    expect((await t.run((ctx) => ctx.db.get("tasks", b.orderId)))?.status).toBe(
      "backlog"
    )
  })

  test("records the final purchase even if the linked task has outstanding work", async () => {
    const { t, client, projectId, phaseId, batch, ready, a, b } = await setup()
    const batchTaskId = await client.mutation(planBatch, {
      ...batch,
      phaseId,
      name,
      dueDate: "2027-01-21",
    })
    await t.run((ctx) =>
      insertSeedTask(ctx, {
        parent: { type: "tasks", id: batchTaskId },
        order: "a",
      })
    )
    await ready(a)
    await ready(b)
    expect(
      await client.mutation(recordOrder, { batchTaskId, ...batch, ...purchase })
    ).toEqual({
      openBatchTaskIds: [batchTaskId],
    })
    const result = await client.query(getBatch, { projectId, batchTaskId })
    expect(result).toMatchObject({
      id: batchTaskId,
      dueDate: "2027-01-21",
      completeMembership: true,
    })
    expect(result?.status).not.toBe("done")
    expect(result?.members).toHaveLength(2)
    expect(
      result?.members.every(
        (row) =>
          row.details?.orderRecorded === true &&
          row.details.purchase?.reference === "A42"
      )
    ).toBe(true)
  })

  test("batch detail is independent of queue filters and hides inaccessible competitions", async () => {
    const { t, client, projectId, phaseId, batch, ready, a, b } = await setup()
    const batchTaskId = await client.mutation(planBatch, {
      ...batch,
      phaseId,
      name,
      dueDate: null,
    })
    expect(
      await client.query(getBatch, { projectId, batchTaskId: a.orderId })
    ).toBeNull()
    await ready(a)
    await client.mutation(recordOrder, {
      batchTaskId,
      ...batch,
      items: [a],
      ...purchase,
    })
    const user = await t.run(async (ctx) => {
      const id = await insertTestUser(ctx)
      await ctx.db.insert("projectMembers", {
        projectId,
        member: { type: "users", id },
      })
      await ctx.db.patch("competitions", a.competitionId, {
        people: { compLead: id, leadDelegate: null, organisers: [] },
      })
      return id
    })
    const restricted = t.withIdentity({ subject: user })
    const args = { projectId, batchTaskId }
    const detail = await restricted.query(getBatch, args)
    expect(detail).toMatchObject({
      id: batchTaskId,
      name,
      dueDate: null,
      completeMembership: false,
      members: [
        { competitionId: a.competitionId, details: { orderRecorded: true } },
      ],
    })
    expect(detail?.members).toHaveLength(1)
    expect(JSON.stringify(detail)).not.toContain(b.competitionId)
    await t.run((ctx) =>
      ctx.db.patch("competitions", b.competitionId, { cancelledAt: Date.now() })
    )
    const unfiltered = await client.query(getBatch, args)
    expect(
      unfiltered?.members.find((row) => row.competitionId === b.competitionId)
    ).toMatchObject({ inactiveReason: "Competition cancelled" })
  })

  test("keeps the saved artwork and purchase together across batch changes", async () => {
    const { client, projectId, phaseId, batch, ready, a, rows } = await setup()
    const savePage = (pageNumber: number) =>
      client.mutation(api.plugins.certificates.mutations.setPdfPage, {
        projectId,
        item: a,
        pageNumber,
        pageId: `page-${String(pageNumber)}`,
      })
    const details = async () =>
      (await rows()).find((row) => row.flowId === a.flowId)?.details
    await savePage(2)
    const batchTaskId = await client.mutation(planBatch, {
      ...batch,
      phaseId,
      name,
    })
    expect(await details()).toMatchObject({
      pdfPage: 2,
      pdfPageId: "page-2",
      batch: { id: batchTaskId, dueDate: "2027-02-20" },
    })
    await ready(a)
    await client.mutation(recordOrder, {
      projectId,
      items: [a],
      batchTaskId,
      ...purchase,
    })
    expect(await details()).toMatchObject({
      pdfPage: 2,
      pdfPageId: "page-2",
      purchase: { reference: "A42" },
    })
    await savePage(3)
    expect(await details()).toMatchObject({
      pdfPage: 3,
      pdfPageId: "page-3",
      batch: { id: batchTaskId },
      purchase: { reference: "A42" },
    })
  })

  test("backfills missing certificate template keys idempotently", async () => {
    const { t, a } = await setup()
    await t.run(async (ctx) => {
      await ctx.db.patch("tasks", a.flowId, {
        name: "Podium Certificates",
        templateKey: undefined,
      })
      await ctx.db.patch("tasks", a.designId, {
        name: "Design Certificate",
        templateKey: undefined,
      })
      await ctx.db.patch("tasks", a.orderId, {
        name: "Certificates Ordered",
        templateKey: undefined,
      })
    })
    const backfill =
      internal.plugins.certificates.mutations.backfillTemplateKeys
    const args = { competitionIds: [a.competitionId] }
    expect(await t.mutation(backfill, { ...args, dryRun: true })).toBe(3)
    expect(await t.mutation(backfill, { ...args, dryRun: false })).toBe(3)
    expect(await t.mutation(backfill, { ...args, dryRun: false })).toBe(0)
    const tasks = await t.run((ctx) =>
      Promise.all([
        ctx.db.get("tasks", a.flowId),
        ctx.db.get("tasks", a.designId),
        ctx.db.get("tasks", a.orderId),
      ])
    )
    expect(tasks.map((task) => task?.templateKey)).toEqual([
      keys.flow,
      keys.design,
      keys.order,
    ])
  })
})
