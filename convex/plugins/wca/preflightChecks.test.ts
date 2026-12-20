import { describe, expect, test } from "vitest"
import { runDeterministicPreflightChecks } from "@/convex/plugins/wca/preflightChecks"
import type { PreflightData } from "@/convex/plugins/wca/preflightData"
import { sampleCompetitionInfo } from "@/convex/plugins/wca/testFixtures"

const REVIEWED_AT = Date.parse("2026-12-20T12:00:00Z")

function makeData(
  competitionOverrides: Partial<PreflightData["competition"]> = {},
  overrides: Partial<Omit<PreflightData, "competition">> = {}
): PreflightData {
  const base = sampleCompetitionInfo({
    id: "DublinSpring2027",
    name: "Dublin Spring 2027",
    short_name: "Dublin Spring 2027",
    city: "Dublin",
    venue: "Community Hall",
    venue_address: "1 Main Street, Dublin",
    start_date: "2027-03-20",
    end_date: "2027-03-20",
    announced_at: null,
    registration_open: "2027-01-10T18:00:00Z",
    registration_close: "2027-03-10T18:00:00Z",
    waiting_list_deadline_date: "2027-03-10T18:00:00Z",
    refund_policy_limit_date: "2027-03-10T18:00:00Z",
    event_change_deadline_date: "2027-03-10T18:00:00Z",
    use_wca_registration: true,
    base_entry_fee_lowest_denomination: 1500,
    currency_code: "EUR",
    "using_payment_integrations?": true,
    guests_enabled: true,
    guest_entry_status: "free",
    guests_per_registration_limit: 2,
    scoretaking_software: "internal",
    latitude_degrees: 53.3498,
    longitude_degrees: -6.2603,
    event_ids: ["333"],
    main_event_id: "333",
    information: "Welcome to Dublin Spring 2027.",
    tabs: [],
  })
  return {
    competition: { ...base, ...competitionOverrides },
    tabs: overrides.tabs ?? [],
    events: overrides.events ?? [
      {
        id: "333",
        rounds: [
          {
            id: "333-r1",
            format: "a",
            timeLimit: { centiseconds: 60000, cumulativeRoundIds: [] },
            cutoff: null,
            linkedRounds: [],
            participationRuleset: {
              participationSource: { type: "registrations" },
              reservedPlaces: null,
            },
          },
        ],
      },
    ],
    schedule: overrides.schedule ?? {
      startDate: "2027-03-20",
      numberOfDays: 1,
      venues: [
        {
          name: "Community Hall",
          latitudeMicrodegrees: 53_349_800,
          longitudeMicrodegrees: -6_260_300,
          countryIso2: "IE",
          timezone: "Europe/Dublin",
          rooms: [
            {
              name: "Main Stage",
              activities: [
                {
                  name: "3x3x3 Round 1",
                  activityCode: "333-r1",
                  startTime: "2027-03-20T10:00:00Z",
                  endTime: "2027-03-20T11:30:00Z",
                  childActivities: [],
                },
              ],
            },
          ],
        },
      ],
    },
  }
}

describe("runDeterministicPreflightChecks", () => {
  test("passes a clean competition with zero findings", () => {
    const result = runDeterministicPreflightChecks(makeData(), REVIEWED_AT)
    expect(result.findings).toEqual([])
    expect(result.passedChecks.length).toBeGreaterThanOrEqual(5)
  })

  test("flags naming capitalization, whitespace, ID mismatch, year, length, and Championships plural", () => {
    const result = runDeterministicPreflightChecks(
      makeData({
        id: "SolvingByTheBarrow",
        name: "Solving By The Barrow Championships Competition",
        short_name: "Solving By The Barrow 2027",
        city: "Carlow ",
      }),
      REVIEWED_AT
    )
    const titles = result.findings.map((f) => f.title)
    expect(titles.some((t) => t.includes("does not match short name"))).toBe(
      true
    )
    expect(titles.some((t) => t.includes("missing year 2027"))).toBe(true)
    expect(titles.some((t) => t.includes("Capitalized article"))).toBe(true)
    expect(titles.some((t) => t.includes("singular"))).toBe(true)
    expect(titles.some((t) => t.includes("unnecessary word"))).toBe(true)
    expect(titles.some((t) => t.includes("whitespace in city"))).toBe(true)
  })

  test("catches unofficial events while allowing 333bf Best of 5 (Reg 9b3a)", () => {
    const data = makeData(
      { event_ids: ["333", "333bf", "fto"], main_event_id: "333" },
      {
        events: [
          {
            id: "333",
            rounds: [
              {
                id: "333-r1",
                format: "a",
                timeLimit: { centiseconds: 60000, cumulativeRoundIds: [] },
                participationRuleset: {
                  participationSource: { type: "registrations" },
                },
              },
            ],
          },
          {
            id: "333bf",
            rounds: [
              {
                id: "333bf-r1",
                format: "5",
                timeLimit: {
                  centiseconds: 60000,
                  cumulativeRoundIds: ["333bf-r1"],
                },
                participationRuleset: {
                  participationSource: { type: "registrations" },
                },
              },
            ],
          },
          {
            id: "fto",
            rounds: [
              {
                id: "fto-r1",
                format: "a",
                timeLimit: { centiseconds: 60000, cumulativeRoundIds: [] },
                participationRuleset: {
                  participationSource: { type: "registrations" },
                },
              },
            ],
          },
        ],
        schedule: {
          startDate: "2027-03-20",
          numberOfDays: 1,
          venues: [
            {
              name: "Community Hall",
              latitudeMicrodegrees: 53_349_800,
              longitudeMicrodegrees: -6_260_300,
              countryIso2: "IE",
              timezone: "Europe/Dublin",
              rooms: [
                {
                  name: "Main Stage",
                  activities: [
                    {
                      name: "3x3x3 R1",
                      activityCode: "333-r1",
                      startTime: "2027-03-20T10:00:00Z",
                      endTime: "2027-03-20T11:00:00Z",
                      childActivities: [],
                    },
                    {
                      name: "3BLD R1",
                      activityCode: "333bf-r1",
                      startTime: "2027-03-20T12:15:00Z",
                      endTime: "2027-03-20T12:35:00Z",
                      childActivities: [],
                    },
                    {
                      name: "FTO R1",
                      activityCode: "fto-r1",
                      startTime: "2027-03-20T13:00:00Z",
                      endTime: "2027-03-20T14:00:00Z",
                      childActivities: [],
                    },
                  ],
                },
              ],
            },
          ],
        },
      }
    )
    const result = runDeterministicPreflightChecks(data, REVIEWED_AT)
    expect(result.findings).toHaveLength(1)
    expect(result.findings[0]).toMatchObject({
      severity: "error",
      category: "events",
      wcaArea: "events",
      source: "auto",
      title: '"fto" is not an official WCA event',
    })
  })

  test("flags mismatched pins with exact distance in metres", () => {
    const data = makeData(
      { latitude_degrees: 53.3498, longitude_degrees: -6.2603 },
      {
        schedule: {
          startDate: "2027-03-20",
          numberOfDays: 1,
          venues: [
            {
              name: "Hall",
              latitudeMicrodegrees: 53_351_800,
              longitudeMicrodegrees: -6_260_300,
              countryIso2: "IE",
              timezone: "Europe/Dublin",
              rooms: [
                {
                  name: "Main",
                  activities: [
                    {
                      name: "3x3x3 R1",
                      activityCode: "333-r1",
                      startTime: "2027-03-20T10:00:00Z",
                      endTime: "2027-03-20T11:00:00Z",
                      childActivities: [],
                    },
                  ],
                },
              ],
            },
          ],
        },
      }
    )
    const result = runDeterministicPreflightChecks(data, REVIEWED_AT)
    const pinFinding = result.findings.find((f) => f.category === "venue")
    expect(pinFinding).toBeDefined()
    expect(pinFinding?.severity).toBe("error")
    expect(pinFinding?.title).toMatch(/22\d m/)
  })

  test("flags Multi-Blind missing submission slot, 3OH overlap, and manual checkbox reminder", () => {
    const data = makeData(
      { event_ids: ["333", "333oh", "333mbf"] },
      {
        events: [
          {
            id: "333",
            rounds: [
              {
                id: "333-r1",
                format: "a",
                timeLimit: { centiseconds: 60000, cumulativeRoundIds: [] },
                participationRuleset: {
                  participationSource: { type: "registrations" },
                },
              },
            ],
          },
          {
            id: "333oh",
            rounds: [
              {
                id: "333oh-r1",
                format: "a",
                timeLimit: { centiseconds: 60000, cumulativeRoundIds: [] },
                participationRuleset: {
                  participationSource: { type: "registrations" },
                },
              },
            ],
          },
          {
            id: "333mbf",
            rounds: [
              {
                id: "333mbf-r1",
                format: "1",
                timeLimit: { centiseconds: 360000, cumulativeRoundIds: [] },
                participationRuleset: {
                  participationSource: { type: "registrations" },
                },
              },
            ],
          },
        ],
        schedule: {
          startDate: "2027-03-20",
          numberOfDays: 1,
          venues: [
            {
              name: "Hall",
              latitudeMicrodegrees: 53_349_800,
              longitudeMicrodegrees: -6_260_300,
              countryIso2: "IE",
              timezone: "Europe/Dublin",
              rooms: [
                {
                  name: "Main",
                  activities: [
                    {
                      name: "3x3x3 R1",
                      activityCode: "333-r1",
                      startTime: "2027-03-20T09:00:00Z",
                      endTime: "2027-03-20T10:00:00Z",
                      childActivities: [],
                    },
                    {
                      name: "Multi-Blind cube submission",
                      activityCode: "other-misc",
                      startTime: "2027-03-20T10:00:00Z",
                      endTime: "2027-03-20T10:30:00Z",
                      childActivities: [],
                    },
                    {
                      name: "3x3x3 One-Handed R1",
                      activityCode: "333oh-r1",
                      startTime: "2027-03-20T10:00:00Z",
                      endTime: "2027-03-20T10:45:00Z",
                      childActivities: [],
                    },
                    {
                      name: "3x3x3 Multi-Blind Attempt 1",
                      activityCode: "333mbf-r1",
                      startTime: "2027-03-20T11:00:00Z",
                      endTime: "2027-03-20T12:00:00Z",
                      childActivities: [],
                    },
                  ],
                },
              ],
            },
          ],
        },
      }
    )
    const result = runDeterministicPreflightChecks(data, REVIEWED_AT)
    const titles = result.findings.map((f) => f.title)
    expect(titles).toContain(
      "Verify early puzzle submission checkbox for Multi-Blind"
    )
    expect(titles).toContain("Multi-Blind submission overlaps 3x3 event")
  })

  test("flags unpaid integration, tight registration buffer, unclear guests, WCA Live + ILR mismatch, and stale Square-1 text", () => {
    const data = makeData(
      {
        "using_payment_integrations?": false,
        registration_open: "2026-12-21T12:00:00Z",
        guest_entry_status: "unclear",
        guests_per_registration_limit: null,
        scoretaking_software: "internal",
        information:
          "If Square-1 is being held, inserts will be used. Doors open at 9 o'clock.",
      },
      {
        tabs: [
          {
            id: 1,
            competition_id: "DublinSpring2027",
            display_order: 1,
            name: "Live Results & Groups",
            content:
              "View results at https://live.worldcubeassociation.org/competitions/123 and groups at https://www.competitiongroups.com/competitions/123",
          },
        ],
      }
    )
    const result = runDeterministicPreflightChecks(data, REVIEWED_AT)
    const titles = result.findings.map((f) => f.title)
    expect(titles).toContain(
      "Paid competition has no payment integration connected"
    )
    expect(titles).toContain(
      "Registration opens under 48 hours from now/announcement"
    )
    expect(titles).toContain("Guest entry status or limit is unclear")
    expect(titles).toContain(
      "WCA Live linked while ILR scoretaking is selected"
    )
    expect(titles).toContain("External Competition Groups link alongside ILR")
    expect(titles).toContain("Possible leftover text for unoffered Square-1")
    // "o'clock" must NOT trigger a false positive for Clock!
    expect(titles.some((t) => t.includes("Clock"))).toBe(false)
    const groupsFinding = result.findings.find(
      (f) => f.title === "External Competition Groups link alongside ILR"
    )
    expect(groupsFinding?.evidence).toContain("Live Results & Groups tab")
  })

  test("points main event findings to the main competition settings page", () => {
    const data = makeData({
      event_ids: ["333", "222"],
      main_event_id: "222",
    })
    const result = runDeterministicPreflightChecks(data, REVIEWED_AT)
    const mainEventFinding = result.findings.find((f) =>
      f.title.startsWith("Non-standard main event")
    )
    expect(mainEventFinding).toMatchObject({
      wcaArea: "edit",
      title: "Non-standard main event (2x2x2 Cube)",
      location: "Competition settings (Main event)",
    })
    expect(mainEventFinding?.evidence).not.toContain("222")
  })

  test("formats dates and round names in plain English without raw codes", () => {
    const data = makeData(
      {
        refund_policy_limit_date: "2027-01-24T19:30:00Z",
        waiting_list_deadline_date: "2027-01-25T19:30:00Z",
        event_ids: ["333", "sq1"],
      },
      {
        events: [
          {
            id: "333",
            rounds: [
              {
                id: "333-r1",
                format: "a",
                timeLimit: { centiseconds: 60_000, cumulativeRoundIds: [] },
                cutoff: null,
                participationRuleset: {
                  participationSource: { type: "registrations" },
                },
              },
            ],
          },
          {
            id: "sq1",
            rounds: [
              {
                id: "sq1-r1",
                format: "a",
                timeLimit: { centiseconds: 60_000, cumulativeRoundIds: [] },
                cutoff: null,
                participationRuleset: {
                  participationSource: { type: "registrations" },
                },
              },
              {
                id: "sq1-r2",
                format: "a",
                timeLimit: null,
                cutoff: null,
                participationRuleset: {
                  participationSource: {
                    type: "round",
                    roundId: "sq1-r1",
                  },
                },
              },
            ],
          },
        ],
      }
    )
    const result = runDeterministicPreflightChecks(data, REVIEWED_AT)
    const refundFinding = result.findings.find(
      (f) => f.title === "Refund and waiting list deadlines differ"
    )
    expect(refundFinding?.evidence).not.toContain("T19:30:00Z")
    expect(refundFinding?.evidence).toContain("24 Jan 2027")
    const timeLimitFinding = result.findings.find((f) =>
      f.title.startsWith("Missing time limit")
    )
    expect(timeLimitFinding?.title).toBe(
      "Missing time limit for Square-1 Round 2"
    )
    expect(timeLimitFinding?.evidence).not.toContain("sq1-r2")
  })
})
