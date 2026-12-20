import { convexTest } from "convex-test"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { api, internal } from "@/convex/_generated/api"
import { sampleCompetitionInfo } from "@/convex/plugins/wca/testFixtures"
import { requirementsUrl } from "@/convex/plugins/wca/preflightReport"
import schema from "@/convex/schema"
import { modules } from "@/convex/test.setup"
import {
  insertBlankCompetition,
  insertCompetitionPhase,
  insertSeedTask,
  insertTestUser,
} from "@/convex/testHelpers"

const details = sampleCompetitionInfo({
  announced_at: null,
  guests_per_registration_limit: 2,
})
const policy =
  "# WCA Competition Requirements Policy\n### Version 5.5 {.version}\n### Announcement Criteria\nCheck the venue."
const report = {
  summary: "Review the venue pin.",
  findings: [
    {
      severity: "warning",
      location: "Schedule",
      title: "Venue pin differs",
      evidence: "The coordinates differ.",
      reference: "Additional check 1",
      recommendation: "Confirm the venue coordinates.",
    },
  ],
}

function completion(content: string, finishReason = "stop") {
  return Response.json({
    model: "test-model",
    choices: [{ finish_reason: finishReason, message: { content } }],
  })
}

async function setup({
  linked = true,
  tabsFail = false,
  stableRounds = false,
  requirements = policy,
  response = completion(JSON.stringify(report)),
} = {}) {
  const t = convexTest(schema, modules)
  const { userId, competitionId, taskId } = await t.run(async (ctx) => {
    const userId = await insertTestUser(ctx, "Organiser")
    const competitionId = await insertBlankCompetition(ctx)
    await ctx.db.patch("competitions", competitionId, {
      people: { compLead: null, leadDelegate: null, organisers: [userId] },
    })
    await ctx.db.insert("serviceTokens", {
      service: "wca",
      accessToken: "wca-secret",
      refreshToken: "",
      expiresAt: Date.now() / 1000 + 3600,
    })
    const phaseId = await insertCompetitionPhase(ctx, competitionId, "Ops", "a")
    const taskId = await insertSeedTask(ctx, {
      name: "Preflight checks",
      parent: { type: "phases", id: phaseId },
      order: "a",
    })
    return { userId, competitionId, taskId }
  })
  if (linked) {
    await t.mutation(internal.plugins.wca.competitionLink.saveCompetitionLink, {
      competitionId,
      wcaCompetitionId: details.id,
      name: details.name,
      url: details.url,
    })
  }
  const user = t.withIdentity({ subject: userId })
  const id = await user.mutation(
    api.integrations.taskIntegrations.mutations.attach,
    {
      taskId,
      integrationId: "wca.preflight",
    }
  )

  const requests: Request[] = []
  vi.stubGlobal(
    "fetch",
    async (input: Request | string | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      requests.push(request)
      if (request.url === requirementsUrl) return new Response(requirements)
      if (request.url === "https://openrouter.ai/api/v1/chat/completions")
        return response
      const base = `https://staging.worldcubeassociation.org/api/v0/competitions/${details.id}`
      switch (request.url) {
        case base:
          return Response.json({
            ...details,
            delegates: [{ name: "Listed Delegate" }],
            new_public_setting: "included",
          })
        case base + "/tabs":
          return tabsFail
            ? new Response("secret-record", { status: 403 })
            : Response.json([
                {
                  competition_id: details.id,
                  name: "Travel",
                  content: "Take the train",
                },
              ])
        case base + "/events?wcif_version=latest":
          return Response.json([
            {
              id: "333",
              rounds: [
                {
                  id: "333-r1",
                  cutoff: { numberOfAttempts: 2, resultValue: 4500 },
                  linkedRounds: ["333-r1", "333-r2"],
                  participationRuleset: stableRounds
                    ? undefined
                    : {
                        participationSource: { type: "registrations" },
                        reservedPlaces: null,
                      },
                  results: [],
                },
              ],
            },
          ])
        case base + "/schedule":
          return Response.json({
            venues: [
              {
                name: "Hall",
                rooms: [
                  {
                    name: "Main",
                    activities: [
                      {
                        activityCode: "333-r1",
                        extensions: [],
                        childActivities: [
                          { activityCode: "333-r1-g1", childActivities: [] },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          })
        default:
          throw new Error("Unexpected request")
      }
    }
  )
  return {
    requests,
    status: () =>
      user.query(api.plugins.wca.preflightStatus.forTask, { taskId }),
    run: async () => {
      await user.mutation(api.integrations.taskIntegrations.mutations.run, {
        id,
      })
      await t.finishAllScheduledFunctions(() => vi.runAllTimers())
      const [row] = await user.query(
        api.integrations.taskIntegrations.queries.listForTask,
        { taskId }
      )
      return row
    },
  }
}

describe("WCA preflight task", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubEnv("DEPLOYMENT_CONTEXT", "staging")
    vi.stubEnv("OPENROUTER_API_KEY", "ai-secret")
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  test("reviews all four page responses, keeps credentials separate and saves only the report and metadata", async () => {
    const { run, requests, status } = await setup()
    expect(await status()).toEqual({
      competitionId: details.id,
      configured: true,
    })
    const row = await run()
    expect(row.lastMessage).toBeNull()
    expect(row.status).toBe("completed")
    expect(row.output).toEqual({
      kind: "wca_preflight",
      competitionId: details.id,
      policyVersion: "5.5",
      model: "test-model",
      report,
    })
    expect(requests).toHaveLength(6)
    for (const request of requests) {
      if (request.url.startsWith("https://openrouter.ai/")) {
        expect(request.headers.get("authorization")).toBe("Bearer ai-secret")
        const body = await request.text()
        for (const value of [
          "Announcement Criteria",
          "Compare venue pins.",
          "Take the train",
          "333-r1-g1",
          "4500",
          "linkedRounds",
          "guests_per_registration_limit",
          "Listed Delegate",
          "new_public_setting",
          "json_schema",
          "openrouter/free",
        ]) {
          expect(body).toContain(value)
        }
        expect(body).not.toMatch(/wca-secret|ai-secret|data_collection/i)
      } else {
        expect(request.method).toBe("GET")
        expect(request.headers.get("authorization")).toBe(
          request.url === requirementsUrl ? null : "Bearer wca-secret"
        )
      }
    }
  })

  test("requires a link before any network calls", async () => {
    const { run, requests, status } = await setup({ linked: false })
    expect((await status()).competitionId).toBeNull()
    expect((await run()).status).toBe("error")
    expect(requests).toHaveLength(0)
  })

  test("requires a server-side key before any network calls", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", undefined)
    const { run, requests, status } = await setup()
    expect((await status()).configured).toBe(false)
    expect((await run()).lastMessage).toContain("OPENROUTER_API_KEY")
    expect(requests).toHaveLength(0)
  })

  test.each([
    { tabsFail: true },
    { stableRounds: true },
    { requirements: "<html>Unavailable</html>" },
  ])("stops before OpenRouter when a source fails %j", async (options) => {
    const { run, requests } = await setup(options)
    expect(await run()).toMatchObject({ status: "error", output: null })
    expect(
      requests.some((request) => request.url.includes("openrouter.ai"))
    ).toBe(false)
  })

  test.each([
    ["truncated", () => completion(JSON.stringify(report), "length")],
    ["malformed", () => completion("secret-record")],
    [
      "invalid finding",
      () => completion(JSON.stringify({ summary: "ok", findings: [{}] })),
    ],
    ["rate limited", () => new Response("secret-record", { status: 429 })],
  ] as const)("rejects a %s provider response", async (_, makeResponse) => {
    const { run } = await setup({ response: makeResponse() })
    const row = await run()
    expect(row).toMatchObject({ status: "error", output: null })
    expect(row.lastMessage).toContain("OpenRouter")
    expect(row.lastMessage).not.toContain("secret-record")
  })
})
