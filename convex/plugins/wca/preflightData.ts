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
  const details = section("competition", detailResult)
  const tabs = section("tabs", tabResult)
  const events = section("events", eventResult)
  const schedule = section("schedule", scheduleResult)

  if (
    details.id !== competitionId ||
    !Array.isArray(details.event_ids) ||
    !Array.isArray(tabs) ||
    !Array.isArray(events) ||
    events.some(
      (event) =>
        !Array.isArray(event.rounds) ||
        event.rounds.some((round) => !("participationRuleset" in round))
    ) ||
    !Array.isArray(schedule.venues) ||
    tabs.some(
      (tab) =>
        tab.competition_id !== competitionId || typeof tab.content !== "string"
    )
  ) {
    throw new Error(
      "The WCA returned incomplete or mismatched competition data. Check the competition link."
    )
  }

  return { competition: details, tabs, events, schedule }
}
