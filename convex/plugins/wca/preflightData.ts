import { z } from "zod"
import { createWcaClient } from "@/convex/plugins/wca/client"
import {
  competitionById,
  competitionEvents,
  competitionSchedule,
  competitionTabs,
} from "@/convex/plugins/wca/openapiClient/sdk.gen"

function section<T>(
  label: string,
  result: { data?: T; response?: Response }
): T {
  if (result.data == null) {
    const status = result.response?.status
    const detail =
      status === undefined ? "request failed" : `HTTP ${String(status)}`
    throw new Error(
      `Could not read the WCA ${label} (${detail}). Check the competition link and WCA service account access.`
    )
  }
  return result.data
}

// Keep competition settings available to the reviewer, including new WCA
// settings. Profiles, live results, scramble sets and third-party WCIF
// extensions are outside the review, even when the API includes them.
const listedPerson = z.object({ name: z.string() })
const tab = z.object({ id: z.number(), name: z.string() })
const activity = z.object({
  name: z.string(),
  activityCode: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  get childActivities() {
    return z.array(activity)
  },
})
const round = z.object({
  id: z.string(),
  format: z.string(),
  timeLimit: z
    .object({
      centiseconds: z.number(),
      cumulativeRoundIds: z.array(z.string()),
    })
    .nullish(),
  cutoff: z
    .object({ numberOfAttempts: z.number(), resultValue: z.number() })
    .nullish(),
  linkedRounds: z.array(z.string()).nullish(),
  participationRuleset: z.object({
    participationSource: z.looseObject({
      type: z.enum(["registrations", "round", "linkedRounds"]),
    }),
    reservedPlaces: z.looseObject({}).nullish(),
  }),
  scrambleSetCount: z.number().optional(),
})

const reviewData = z.object({
  competition: z.looseObject({
    id: z.string(),
    name: z.string(),
    event_ids: z.array(z.string()),
    tabs: z.array(tab),
    delegates: z.array(listedPerson),
    organizers: z.array(listedPerson),
  }),
  tabs: z.array(
    tab.extend({
      competition_id: z.string(),
      content: z.string(),
      display_order: z.number(),
    })
  ),
  events: z.array(
    z.object({
      id: z.string(),
      rounds: z.array(round),
      qualification: z.looseObject({}).nullish(),
      competitorLimit: z.number().nullish(),
    })
  ),
  schedule: z.object({
    startDate: z.string().nullable(),
    numberOfDays: z.number(),
    venues: z.array(
      z.object({
        name: z.string(),
        latitudeMicrodegrees: z.number().nullable(),
        longitudeMicrodegrees: z.number().nullable(),
        countryIso2: z.string(),
        timezone: z.string(),
        rooms: z.array(
          z.object({ name: z.string(), activities: z.array(activity) })
        ),
      })
    ),
  }),
})

export type PreflightData = z.infer<typeof reviewData>

function sameIds<T extends string | number>(expected: T[], actual: T[]) {
  const ids = new Set(expected)
  return (
    expected.length === actual.length &&
    actual.every((id) => ids.delete(id)) &&
    ids.size === 0
  )
}

// These are the competition page's four API responses. The separate WCIF
// sections avoid fetching registrations or the authenticated WCIF roster.
export async function fetchPreflightData(
  accessToken: string,
  competitionId: string
) {
  const options = {
    client: createWcaClient(accessToken),
    path: { competitionId },
    signal: AbortSignal.timeout(30_000),
  }
  const [detailResult, tabResult, eventResult, scheduleResult] =
    await Promise.all([
      competitionById(options),
      competitionTabs(options),
      // Stable WCIF drops linked rounds and can suggest a missing advancement rule.
      competitionEvents({ ...options, query: { wcif_version: "latest" } }),
      competitionSchedule(options),
    ])
  const parsed = reviewData.safeParse({
    competition: section("competition", detailResult),
    tabs: section("tabs", tabResult),
    events: section("events", eventResult),
    schedule: section("schedule", scheduleResult),
  })
  // These endpoints can be updated independently while a draft is edited.
  // Never claim full coverage when an event or tab response is incomplete.
  if (parsed.success) {
    const { competition, tabs, events } = parsed.data
    if (
      competition.id === competitionId &&
      sameIds(
        competition.event_ids,
        events.map((event) => event.id)
      ) &&
      sameIds(
        competition.tabs.map((item) => item.id),
        tabs.map((item) => item.id)
      ) &&
      tabs.every((item) => item.competition_id === competitionId)
    )
      return parsed.data
  }
  throw new Error(
    "The WCA returned incomplete or mismatched competition data. Check the link and run again."
  )
}
