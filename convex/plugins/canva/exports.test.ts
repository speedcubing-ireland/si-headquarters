import { convexTest } from "convex-test"
import { afterEach, expect, test, vi } from "vitest"
import { api } from "@/convex/_generated/api"
import { fetchCanvaDesignPage } from "@/convex/plugins/canva/helpers"
import schema from "@/convex/schema"
import { CERTIFICATE_TASK_KEYS as keys } from "@/convex/templates/registry"
import { modules } from "@/convex/test.setup"
import {
  insertBlankCompetition,
  insertBlankProject,
  insertCompetitionPhase,
  insertSeedTask,
  seedVolunteerTestUser,
} from "@/convex/testHelpers"

vi.mock(import("@/convex/integrations/tokens"), async (importOriginal) => ({
  ...(await importOriginal()),
  resolveValidServiceToken: () => Promise.resolve("test-access-token"),
}))

afterEach(() => {
  vi.restoreAllMocks()
})

async function setup(savePageIds = false) {
  const t = convexTest(schema, modules)
  const { projectId, lead, rows } = await t.run(async (ctx) => {
    const lead = await seedVolunteerTestUser(ctx)
    const projectId = await insertBlankProject(ctx)
    await ctx.db.patch("projects", projectId, {
      leadUserId: lead,
      workbenches: ["certificates"],
    })

    const rows = []
    for (const pageNumber of [2, 4]) {
      const competitionId = await insertBlankCompetition(ctx)
      const phaseId = await insertCompetitionPhase(
        ctx,
        competitionId,
        "Setup",
        "a"
      )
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
      })
      const orderId = await insertSeedTask(ctx, {
        parent,
        order: "b",
        templateKey: keys.order,
      })
      const canvaDesignId = `DAF123page${String(pageNumber)}`
      const integrationId = await ctx.db.insert("taskIntegrations", {
        taskId: designId,
        integrationId: "canva.certificates",
        status: "awaiting_manual_share",
        lastMessage: null,
        lastRunAt: null,
        runId: null,
        output: {
          kind: "canva_design",
          designId: canvaDesignId,
          designUrl: `https://www.canva.com/design/${canvaDesignId}/edit`,
        },
      })
      rows.push({
        integrationId,
        item: { competitionId, flowId, designId, orderId },
        canvaDesignId,
        pageNumber,
      })
    }
    return { projectId, lead, rows }
  })

  const client = t.withIdentity({ subject: lead })
  for (const { item, pageNumber } of rows) {
    await client.mutation(api.plugins.certificates.mutations.setPdfPage, {
      projectId,
      item,
      pageNumber,
      pageId: savePageIds ? `saved-page-${String(pageNumber)}` : undefined,
    })
  }
  const exportRows = rows.map(({ item, canvaDesignId, pageNumber }) => ({
    projectId,
    flowId: item.flowId,
    expectedDesignId: canvaDesignId,
    expectedPageNumber: pageNumber,
    expectedPageId: savePageIds
      ? `saved-page-${String(pageNumber)}`
      : undefined,
  }))
  return { t, client, exportRows, rows }
}

test("exports each certificate's persisted page and rejects a stale dialog", async () => {
  const { client, exportRows } = await setup()
  const requestedPages: number[][] = []
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : input.toString()
      if (url.includes("/designs/")) {
        return Response.json({
          design: { title: "Test certificate", page_count: 7 },
        })
      }
      if (init?.method === "POST") {
        if (typeof init.body !== "string")
          throw new Error("Missing export body")
        const body = JSON.parse(init.body) as {
          format: { pages: number[] }
        }
        requestedPages.push(body.format.pages)
        return Response.json({ job: { id: "job" } })
      }
      return Response.json({
        job: {
          status: "success",
          urls: ["https://example.com/certificate.pdf"],
        },
      })
    })
  const exportPdf = api.plugins.canva.exports.exportPdf

  await expect(
    client.action(exportPdf, { ...exportRows[0], expectedPageNumber: 1 })
  ).resolves.toMatchObject({ success: false, reviewPage: true })
  expect(fetchMock).not.toHaveBeenCalled()

  for (const args of exportRows) {
    await expect(client.action(exportPdf, args)).resolves.toMatchObject({
      success: true,
      filename: `Test-certificate-p${String(args.expectedPageNumber)}.pdf`,
    })
  }
  expect(requestedPages).toEqual([[2], [4]])
})

test("a removed saved page asks for review instead of exporting page one", async () => {
  const { client, exportRows } = await setup()
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(() =>
      Promise.resolve(
        Response.json({ design: { title: "Test certificate", page_count: 1 } })
      )
    )
  await expect(
    client.action(api.plugins.canva.exports.exportPdf, exportRows[0])
  ).resolves.toMatchObject({ success: false, reviewPage: true })
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

test("cannot export a saved page without project access", async () => {
  const { t, exportRows } = await setup()
  const fetchMock = vi.spyOn(globalThis, "fetch")
  await expect(
    t.action(api.plugins.canva.exports.exportPdf, exportRows[0])
  ).rejects.toThrow()
  expect(fetchMock).not.toHaveBeenCalled()
})

test("rejects a Canva thumbnail that belongs to a different page", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({
      items: [
        { page_number: 1, thumbnail: { url: "https://example.com/page1.png" } },
      ],
    })
  )
  await expect(
    fetchCanvaDesignPage("test-access-token", "design", 3)
  ).resolves.toBeUndefined()
})

test("asks for review when Canva changes the artwork at a saved page number", async () => {
  const { client, exportRows } = await setup(true)
  const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation((input) =>
    Promise.resolve(
      (input instanceof Request ? input.url : input.toString()).includes(
        "/pages"
      )
        ? Response.json({ items: [{ id: "moved-page", page_number: 2 }] })
        : Response.json({
            design: { title: "Test certificate", page_count: 7 },
          })
    )
  )
  await expect(
    client.action(api.plugins.canva.exports.exportPdf, exportRows[0])
  ).resolves.toMatchObject({ success: false, reviewPage: true })
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

test("gallery previews reject replacement artwork at the same page number", async () => {
  const { client, rows } = await setup(true)
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json({
      items: [
        {
          id: "actual",
          page_number: 2,
          thumbnail: { url: "https://example.com/preview.png" },
        },
      ],
    })
  )
  const preview = (pageId: string) =>
    client.action(api.plugins.canva.links.refreshThumbnail, {
      id: rows[0].integrationId,
      pageNumber: 2,
      pageId,
    })
  expect(await preview("saved-page-2")).toMatchObject({ success: false })
  expect(await preview("actual")).toMatchObject({
    success: true,
    thumbnailUrl: "https://example.com/preview.png",
  })
})
