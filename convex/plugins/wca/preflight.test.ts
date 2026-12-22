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

const GEMINI_URL = "https://generativelanguage.googleapis.com/v1/interactions"

const details = sampleCompetitionInfo({
  announced_at: null,
  event_ids: ["333"],
  main_event_id: "333",
  short_name: "Sample Open 2027",
  name: "Sample Open 2027",
  id: "SampleOpen2027",
  start_date: "2027-03-01",
  end_date: "2027-03-01",
  registration_open: "2027-01-10T18:00:00Z",
  registration_close: "2027-02-20T18:00:00Z",
  waiting_list_deadline_date: "2027-02-20T18:00:00Z",
  refund_policy_limit_date: "2027-02-20T18:00:00Z",
  event_change_deadline_date: "2027-02-20T18:00:00Z",
  latitude_degrees: 53.3498,
  longitude_degrees: -6.2603,
  tabs: [{ id: 1, name: "Travel" }],
  guests_per_registration_limit: 2,
  guest_entry_status: "free",
  guests_enabled: true,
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
  "## <article-A><speedsolving><speedsolving> Article A: Speedsolving\n- A1a) Time limit per attempt or cumulative.\n- A1b) Excluded subsection.\n- A2b) Scrambling procedure.\n- A2c) Excluded subsection.",
  "## <article-H><multi-blind><multiblind> Article H: 3x3x3 Multi-Blind\n- H1a) Submit number of puzzles before attempt.",
].join("\n\n")
const aiReport = {
  summary: "Check the venue coordinates before submitting.",
  findings: [
    {
      severity: "warning" as const,
      category: "venue" as const,
      wcaArea: "schedule" as const,
      title: "Venue pin wording needs confirmation",
      location: "Travel tab",
      evidence: "The description names a different entrance.",
      reference: "Announcement Criteria 2.1",
      recommendation: "Clarify which entrance the pin marks.",
    },
  ],
}

function geminiInteraction(
  content: string,
  { status = "completed", model = "gemini-helium" } = {}
) {
  return Response.json({
    object: "interaction",
    model,
    status,
    steps: [
      { type: "thought", signature: "sig" },
      { type: "model_output", content: [{ type: "text", text: content }] },
    ],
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
  response = () => geminiInteraction(JSON.stringify(aiReport)),
}: {
  linked?: boolean
  tabsFail?: boolean
  stableRounds?: boolean
  page?: typeof details
  relinkDuringFetch?: boolean
  requirements?: string
  regulations?: string
  response?: Response | (() => Response)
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
      if (request.url === GEMINI_URL) {
        request.signal.throwIfAborted()
        return typeof response === "function" ? response() : response.clone()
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
                  timeLimit: { centiseconds: 60000, cumulativeRoundIds: [] },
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
            numberOfDays: 1,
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
                        startTime: "2027-03-01T10:00:00Z",
                        endTime: "2027-03-01T11:00:00Z",
                        activityCode: "333-r1",
                        extensions: [{ data: "private-extension" }],
                        childActivities: [
                          {
                            name: "Group 1",
                            startTime: "2027-03-01T10:00:00Z",
                            endTime: "2027-03-01T10:15:00Z",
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
          throw new Error(`Unexpected request: ${request.url}`)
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
  const finish = async (stepMs = 1) => {
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(stepMs))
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
    run: async (stepMs?: number) => {
      await start()
      return finish(stepMs)
    },
  }
}

describe("WCA preflight task (Gemini Helium)", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-20T12:00:00Z"))
    vi.stubEnv("DEPLOYMENT_CONTEXT", "staging")
    vi.stubEnv("GEMINI_API_KEY", "ai-secret")
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  test("reviews all four page responses via Gemini Interactions API with deterministic checks", async () => {
    const { run, requests, status } = await setup()
    expect(await status()).toEqual({
      competitionId: details.id,
      competitionName: details.name,
      competitionUrl: details.url,
      configured: true,
    })
    const startedAt = Date.now()
    const row = await run()
    expect(row.lastMessage).toBeNull()
    expect(row.status).toBe("completed")
    expect(row.output).toMatchObject({
      kind: "wca_preflight",
      competitionId: details.id,
      policyVersion: "5.5",
      model: "gemini-helium",
      report: {
        summary: aiReport.summary,
      },
    })
    if (row.output?.kind !== "wca_preflight")
      throw new Error("Missing WCA report")
    expect(row.output.reviewedAt).toBeGreaterThanOrEqual(startedAt)
    expect(row.output.reviewedAt).toBeLessThanOrEqual(Date.now())
    expect(row.output.report.passedChecks).toContain(
      "Name, short name, ID & whitespace"
    )
    expect(row.output.report.passedChecks).toContain(
      "Venue pin matches schedule (0 m)"
    )
    expect(row.output.report.findings).toContainEqual({
      ...aiReport.findings[0],
      source: "ai",
    })
    expect(requests).toHaveLength(7)
    for (const request of requests) {
      if (request.url === GEMINI_URL) {
        expect(request.headers.get("x-goog-api-key")).toBe("ai-secret")
        expect(request.headers.get("authorization")).toBeNull()
        const body = await request.text()
        const payload = JSON.parse(body) as Record<string, unknown>
        expect(payload.model).toBe("gemini-helium")
        expect(payload.store).toBe(false)
        expect(payload.generation_config).toEqual({ thinking_level: "high" })
        expect(payload.response_format).toMatchObject({
          type: "text",
          mime_type: "application/json",
        })
        const responseSchemaText = JSON.stringify(payload.response_format)
        expect(responseSchemaText).not.toContain('"maxItems"')
        expect(responseSchemaText).not.toContain('"$schema"')
        expect(responseSchemaText).not.toContain('"maxLength"')
        expect(responseSchemaText).not.toContain('"minLength"')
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
          "H1a) Submit number of puzzles",
          "A1a) Time limit per attempt",
          "April 1, 2026",
          "Listed Delegate",
          "Listed Organiser",
          "new_public_setting",
          "computedFacts",
          "alreadyFlaggedByAutoChecks",
          "Competitors solve concurrently",
        ]) {
          expect(body).toContain(value)
        }
        expect(body).not.toMatch(
          /wca-secret|ai-secret|private-|personId|scrambleSets|Article 2:|Article 10:|Excluded article|Excluded subsection|openrouter/i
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

  test("rechecks the link before sending the draft to Gemini", async () => {
    const { run, requests } = await setup({ relinkDuringFetch: true })
    expect((await run()).lastMessage).toContain("link changed")
    expect(requests.some((r) => r.url === GEMINI_URL)).toBe(false)
  })

  test("failed retries keep the previous report and its original timestamp", async () => {
    const { run, start, read, finish, link } = await setup()
    const first = await run()
    vi.advanceTimersByTime(60_000)
    vi.stubEnv("GEMINI_API_KEY", undefined)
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
    vi.stubEnv("GEMINI_API_KEY", "ai-secret\ninvalid")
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
    vi.stubEnv("GEMINI_API_KEY", undefined)
    const { run, requests, status } = await setup()
    expect((await status()).configured).toBe(false)
    expect((await run()).lastMessage).toContain("GEMINI_API_KEY")
    expect(requests).toHaveLength(0)
  })

  test.each([
    { tabsFail: true },
    { stableRounds: true },
    { page: { ...details, event_ids: ["333", "444"] } },
    { page: { ...details, tabs: [{ id: 2, name: "Venue" }] } },
    { requirements: "<html>Unavailable</html>" },
    { regulations: "<html>Unavailable</html>" },
  ])("stops before Gemini when a source fails %j", async (options) => {
    const { run, requests } = await setup(options)
    expect(await run()).toMatchObject({ status: "error", output: null })
    expect(requests.some((request) => request.url === GEMINI_URL)).toBe(false)
  })

  test("retries transient 503 responses and succeeds when Gemini recovers", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0)
    const warn = vi.spyOn(console, "warn").mockImplementation(vi.fn())
    let geminiCalls = 0
    const { start, read, t, requests } = await setup({
      response: () => {
        geminiCalls += 1
        if (geminiCalls === 1) {
          return new Response(
            JSON.stringify({
              error: {
                code: 503,
                status: "UNAVAILABLE",
                message: "This model is currently experiencing high demand.",
              },
            }),
            { status: 503, headers: { "Retry-After": "3" } }
          )
        }
        return geminiInteraction(JSON.stringify(aiReport))
      },
    })
    await start()
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1_000))
    const row = await read()
    expect(geminiCalls).toBe(2)
    expect(requests.filter((r) => r.url === GEMINI_URL)).toHaveLength(2)
    expect(warn).toHaveBeenCalledWith(
      "WCA preflight Gemini request failed",
      expect.objectContaining({
        model: "gemini-helium",
        attempt: 1,
        httpStatus: 503,
        status: "UNAVAILABLE",
      })
    )
    expect(row.status).toBe("completed")
    expect(row.lastMessage).toBeNull()
  })

  test("fails immediately without sleeping if Retry-After exceeds the timeout budget", async () => {
    vi.spyOn(console, "warn").mockImplementation(vi.fn())
    let geminiCalls = 0
    const { run } = await setup({
      response: () => {
        geminiCalls += 1
        return new Response("secret-record", {
          status: 503,
          headers: { "Retry-After": "600" },
        })
      },
    })
    const row = await run()
    expect(geminiCalls).toBe(1)
    expect(row).toMatchObject({ status: "error", output: null })
    expect(row.lastMessage).toBe(
      "Gemini is temporarily busy due to high demand. Wait a moment and run the checks again."
    )
    expect(row.lastMessage).not.toContain("secret-record")
  })

  test("gives up after exhausting retries on persistent 503 responses", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0)
    vi.spyOn(console, "warn").mockImplementation(vi.fn())
    let geminiCalls = 0
    const { run } = await setup({
      response: () => {
        geminiCalls += 1
        return new Response("secret-record", { status: 503 })
      },
    })
    const row = await run(30_000)
    expect(geminiCalls).toBe(5)
    expect(row).toMatchObject({ status: "error", output: null })
    expect(row.lastMessage).toBe(
      "Gemini is temporarily busy due to high demand. Wait a moment and run the checks again."
    )
    expect(row.lastMessage).not.toContain("secret-record")
  })

  test.each([
    [
      "incomplete",
      () =>
        geminiInteraction(JSON.stringify(aiReport), { status: "incomplete" }),
    ],
    ["malformed", () => geminiInteraction("secret-record")],
    [
      "invalid finding",
      () =>
        geminiInteraction(JSON.stringify({ summary: "ok", findings: [{}] })),
    ],
    ["rate limited", () => new Response("secret-record", { status: 429 })],
    ["unauthorized", () => new Response("secret-record", { status: 403 })],
  ] as const)("rejects a %s provider response", async (_, makeResponse) => {
    vi.spyOn(console, "warn").mockImplementation(vi.fn())
    const { run, requests } = await setup({ response: makeResponse() })
    const row = await run()
    expect(requests.filter((r) => r.url === GEMINI_URL)).toHaveLength(1)
    expect(row).toMatchObject({ status: "error", output: null })
    expect(row.lastMessage).toContain("Gemini")
    expect(row.lastMessage).not.toContain("secret-record")
  })
})
