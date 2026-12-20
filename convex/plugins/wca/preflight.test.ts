import { convexTest } from "convex-test"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { api, internal } from "@/convex/_generated/api"
import { sampleCompetitionInfo } from "@/convex/plugins/wca/testFixtures"
import {
  regulationsUrl,
  requirementsUrl,
} from "@/convex/plugins/wca/preflightReport"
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
  event_ids: ["333"],
  tabs: [{ id: 1, name: "Travel" }],
  guests_per_registration_limit: 2,
})
const policy =
  "# WCA Competition Requirements Policy\n### Version 5.5 {.version}\n### Announcement Criteria\nCheck the venue."
const regulationsDoc = [
  "# WCA Regulations",
  "<version>Version: April 1, 2026",
  "## <article-1><officials><officials> Article 1: Officials\n- 1a) Delegate.",
  "## <article-2><competitors><competitors> Article 2: Competitors\n- 2a) Excluded article.",
  "## <article-9><events><events> Article 9: Events\n- 9p1) At least 25% of competitors must be eliminated between consecutive rounds of the same event.",
  "## <article-10><solved-state><solvedstate> Article 10: Solved State\n- 10a) Excluded article.",
].join("\n\n")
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
  page = details,
  relinkDuringFetch = false,
  requirements = policy,
  regulations = regulationsDoc,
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
  const link = (wcaCompetitionId: string) =>
    t.mutation(internal.plugins.wca.competitionLink.saveCompetitionLink, {
      competitionId,
      wcaCompetitionId,
      name: details.name,
      url: details.url,
    })
  if (linked) await link(details.id)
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
      if (request.url === regulationsUrl) return new Response(regulations)
      if (request.url === "https://openrouter.ai/api/v1/chat/completions") {
        request.signal.throwIfAborted()
        return response
      }
      const base = `https://staging.worldcubeassociation.org/api/v0/competitions/${details.id}`
      switch (request.url) {
        case base:
          if (relinkDuringFetch) await link("Other2027")
          return Response.json({
            ...page,
            delegates: [
              { name: "Listed Delegate", email: "private-profile@example.com" },
            ],
            organizers: [
              { name: "Listed Organiser", avatar: { url: "private-avatar" } },
            ],
            new_public_setting: "included",
          })
        case base + "/tabs":
          return tabsFail
            ? new Response("secret-record", { status: 403 })
            : Response.json([
                {
                  id: 1,
                  display_order: 1,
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
                  format: "a",
                  cutoff: { numberOfAttempts: 2, resultValue: 4500 },
                  linkedRounds: ["333-r1", "333-r2"],
                  participationRuleset: stableRounds
                    ? undefined
                    : {
                        participationSource: { type: "registrations" },
                        reservedPlaces: null,
                      },
                  results: [{ personId: 99, attempts: [] }],
                  scrambleSets: [{ scrambles: ["private-scramble"] }],
                },
              ],
            },
          ])
        case base + "/schedule":
          return Response.json({
            startDate: details.start_date,
            numberOfDays: 2,
            venues: [
              {
                name: "Hall",
                latitudeMicrodegrees: 53349800,
                longitudeMicrodegrees: -6260300,
                timezone: "Europe/Dublin",
                countryIso2: "IE",
                rooms: [
                  {
                    name: "Main",
                    activities: [
                      {
                        name: "First round",
                        startTime: "2026-03-01T10:00:00Z",
                        endTime: "2026-03-01T11:00:00Z",
                        activityCode: "333-r1",
                        extensions: [{ data: "private-extension" }],
                        childActivities: [
                          {
                            name: "Group 1",
                            startTime: "2026-03-01T10:00:00Z",
                            endTime: "2026-03-01T10:15:00Z",
                            activityCode: "333-r1-g1",
                            childActivities: [],
                          },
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
  const start = () =>
    user.mutation(api.integrations.taskIntegrations.mutations.run, {
      id,
      input: { expectedWcaCompetitionId: details.id },
    })
  const read = async () => {
    const [row] = await user.query(
      api.integrations.taskIntegrations.queries.listForTask,
      { taskId }
    )
    return row
  }
  const finish = async () => {
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(0))
    return read()
  }
  return {
    requests,
    link,
    read,
    start,
    finish,
    t,
    id,
    user,
    competitionId,
    status: () =>
      user.query(api.plugins.wca.preflightStatus.forTask, { taskId }),
    run: async () => {
      await start()
      return finish()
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
    vi.restoreAllMocks()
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
      reviewedAt: Date.now(),
      policyVersion: "5.5",
      model: "test-model",
      report,
    })
    expect(requests).toHaveLength(7)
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
          "Article 1: Officials",
          "9p1) At least 25% of competitors must be eliminated",
          "April 1, 2026",
          "Listed Delegate",
          "Listed Organiser",
          "new_public_setting",
          "json_schema",
          "openrouter/free",
        ]) {
          expect(body).toContain(value)
        }
        expect(body).not.toMatch(
          /wca-secret|ai-secret|data_collection|private-|personId|scrambleSets|Article 2:|Article 10:|Excluded article/i
        )
      } else {
        expect(request.method).toBe("GET")
        expect(request.headers.get("authorization")).toBe(
          request.url === requirementsUrl || request.url === regulationsUrl
            ? null
            : "Bearer wca-secret"
        )
      }
    }
  })

  test("unlinking through the competition footer clears both records and hides the report", async () => {
    const { run, user, competitionId, t, status, read } = await setup()
    expect((await run()).status).toBe("completed")
    const [resource] = await user.query(
      api.integrations.objectResources.listForObject,
      {
        object: { type: "competitions", id: competitionId },
      }
    )
    await user.mutation(api.integrations.objectResources.removeResource, {
      id: resource._id,
    })
    expect((await status()).competitionId).toBeNull()
    expect((await read()).output).toBeNull()
    const competition = await t.run((ctx) =>
      ctx.db.get("competitions", competitionId)
    )
    expect(competition?.wcaCompetitionId).toBeUndefined()
  })

  test("asks stale clients without an expected link to refresh", async () => {
    const { user, id, finish, requests } = await setup()
    await user.mutation(api.integrations.taskIntegrations.mutations.run, { id })
    const row = await finish()
    expect(row.status).toBe("error")
    expect(row.lastMessage).toBe("Refresh the page and run the checks again.")
    expect(requests).toHaveLength(0)
  })

  test("a queued review cannot switch to a different competition", async () => {
    const { start, finish, link, requests } = await setup()
    await start()
    await link("Other2027")
    expect((await finish()).lastMessage).toContain("link changed")
    expect(requests).toHaveLength(0)
  })

  test("rechecks the link before sending the draft to OpenRouter", async () => {
    const { run, requests } = await setup({ relinkDuringFetch: true })
    expect((await run()).lastMessage).toContain("link changed")
    expect(requests.some((r) => r.url.includes("openrouter.ai"))).toBe(false)
  })

  test("failed retries keep the previous report and its original timestamp", async () => {
    const { run, start, read, finish, link } = await setup()
    const first = await run()
    vi.advanceTimersByTime(60_000)
    vi.stubEnv("OPENROUTER_API_KEY", undefined)
    await start()
    expect(await read()).toMatchObject({
      status: "running",
      output: first.output,
    })
    const retry = await finish()
    expect(retry).toMatchObject({ status: "error", output: first.output })
    expect(retry.lastRunAt).not.toEqual(first.lastRunAt)
    await link("Other2027")
    expect((await read()).output).toBeNull()
  })

  test("a lost action releases its run lock and late results cannot overwrite a retry", async () => {
    const { t, start, read, id, run } = await setup()
    await start()
    const pending = await read()
    expect(pending.status).toBe("running")
    await t.run(async (ctx) => {
      const queued = await ctx.db.system.query("_scheduled_functions").take(2)
      const action = queued.find((job) => job.name.endsWith("runIntegration"))
      if (!action) throw new Error("Missing scheduled action")
      await ctx.scheduler.cancel(action._id)
    })
    await t.finishAllScheduledFunctions(() =>
      vi.advanceTimersByTime(11 * 60_000)
    )
    const expired = await read()
    expect(expired).toMatchObject({ status: "error", runId: null })
    expect(expired.lastMessage).toContain("timed out")
    const retry = await run()
    expect(retry.status).toBe("completed")
    if (pending.runId === null) throw new Error("Missing run id")
    await t.mutation(
      internal.integrations.taskIntegrations.mutations.applyRunResult,
      {
        integrationRowId: id,
        runId: pending.runId,
        status: "error",
        lastMessage: "late",
        output: null,
      }
    )
    await t.finishAllScheduledFunctions(() =>
      vi.advanceTimersByTime(11 * 60_000)
    )
    expect(await read()).toEqual(retry)
  })

  test("a five-minute provider timeout becomes a retryable task error", async () => {
    const { run } = await setup()
    const timeout = AbortSignal.timeout.bind(AbortSignal)
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) =>
      ms === 5 * 60_000 ? AbortSignal.abort() : timeout(ms)
    )
    const row = await run()
    expect(row).toMatchObject({ status: "error", runId: null, output: null })
    expect(row.lastMessage).toContain("five minutes")
  })

  test("does not echo a malformed credential in a task error", async () => {
    const { run, requests } = await setup()
    vi.stubEnv("OPENROUTER_API_KEY", "ai-secret\ninvalid")
    const row = await run()
    expect(row.status).toBe("error")
    expect(row.lastMessage).not.toContain("ai-secret")
    expect(requests).toHaveLength(0)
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
    { page: { ...details, event_ids: ["333", "444"] } },
    { page: { ...details, tabs: [{ id: 2, name: "Venue" }] } },
    { requirements: "<html>Unavailable</html>" },
    { regulations: "<html>Unavailable</html>" },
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
