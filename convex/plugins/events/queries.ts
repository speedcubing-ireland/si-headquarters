import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { QueryCtx } from "@/convex/_generated/server"
import { internalQuery } from "@/convex/_generated/server"
import { MAX_EVENT_REPORT_SOURCES } from "@/convex/plugins/events/constants"
import { DEFAULT_RESOURCE_KEYS } from "@/convex/integrations/constants"
import { requireEventsDashboardAccess } from "@/convex/permissions/principal"
import {
  eventReportSheetValidator,
  eventScheduleSnapshotValidator,
  wcaEventSnapshotValidator,
  type EventReportSheet,
} from "@/convex/plugins/events/validators"
import { isFeatureEnabled } from "@/config/lib/organisation"
import { ConvexError, v, type Infer } from "convex/values"

export const reportCompetitionValidator = v.object({
  competitionId: v.id("competitions"),
  competitionName: v.string(),
  dates: v.object({
    from: v.nullable(v.string()),
    to: v.nullable(v.string()),
  }),
  wcaCompetitionId: v.nullable(v.string()),
  sheet: v.nullable(eventReportSheetValidator),
})

export type ReportCompetition = Infer<typeof reportCompetitionValidator>

function assertWithinSourceLimit(count: number): void {
  if (count > MAX_EVENT_REPORT_SOURCES) {
    throw new ConvexError({
      code: "BAD_REQUEST",
      message: `The events report supports at most ${String(MAX_EVENT_REPORT_SOURCES)} linked competition sheets.`,
    })
  }
}

async function loadLinkedSheets(
  ctx: QueryCtx
): Promise<Map<Id<"competitions">, EventReportSheet>> {
  const sheetRows = await ctx.db
    .query("objectLinkedResources")
    .withIndex(
      "by_object_type_and_resourceType_and_resourceKey_and_object_id",
      (q) =>
        q
          .eq("object.type", "competitions")
          .eq("resourceType", "googleSheet")
          .eq("resourceKey", DEFAULT_RESOURCE_KEYS.googleSheet)
    )
    .take(MAX_EVENT_REPORT_SOURCES + 1)
  assertWithinSourceLimit(sheetRows.length)

  const sheetsByCompetition = new Map<Id<"competitions">, EventReportSheet>()
  for (const resource of sheetRows) {
    if (
      resource.object.type !== "competitions" ||
      resource.data.resourceType !== "googleSheet"
    ) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "A default Google Sheet resource has inconsistent data.",
      })
    }
    if (sheetsByCompetition.has(resource.object.id)) {
      throw new ConvexError({
        code: "CONFLICT",
        message: `Competition ${resource.object.id} has multiple default Google Sheet resources.`,
      })
    }
    sheetsByCompetition.set(resource.object.id, {
      sheetId: resource.data.sheetId,
      title: resource.data.title,
      url: resource.data.url,
    })
  }
  return sheetsByCompetition
}

async function resolveWcaLinkedCompetitions(
  ctx: QueryCtx,
  wcaCompetitionIds: readonly string[]
): Promise<Map<Id<"competitions">, Doc<"competitions">>> {
  const matches = await Promise.all(
    [...new Set(wcaCompetitionIds)].map((wcaCompetitionId) =>
      ctx.db
        .query("competitions")
        .withIndex("by_wcaCompetitionId", (q) =>
          q.eq("wcaCompetitionId", wcaCompetitionId)
        )
        .first()
    )
  )
  return new Map(
    matches
      .filter((competition) => competition !== null)
      .map((competition) => [competition._id, competition])
  )
}

async function loadReportCompetitions(
  ctx: QueryCtx,
  wcaCompetitionIds: readonly string[]
): Promise<ReportCompetition[]> {
  if (!isFeatureEnabled("events")) {
    throw new ConvexError({
      code: "NOT_FOUND",
      message: "Events are not enabled for this organisation.",
    })
  }
  await requireEventsDashboardAccess(ctx)

  const [sheetsByCompetition, wcaLinked] = await Promise.all([
    loadLinkedSheets(ctx),
    resolveWcaLinkedCompetitions(ctx, wcaCompetitionIds),
  ])

  const competitionIds = new Set<Id<"competitions">>([
    ...sheetsByCompetition.keys(),
    ...wcaLinked.keys(),
  ])

  return (
    await Promise.all(
      [...competitionIds].map(
        async (competitionId): Promise<ReportCompetition | null> => {
          const competition =
            wcaLinked.get(competitionId) ??
            (await ctx.db.get("competitions", competitionId))
          if (competition === null) {
            return null
          }
          return {
            competitionId,
            competitionName: competition.name,
            dates: competition.compDates,
            wcaCompetitionId: competition.wcaCompetitionId ?? null,
            sheet: sheetsByCompetition.get(competitionId) ?? null,
          }
        }
      )
    )
  ).filter((entry): entry is ReportCompetition => entry !== null)
}

export const loadReportContext = internalQuery({
  args: { wcaCompetitionIds: v.array(v.string()) },
  returns: v.object({
    competitions: v.array(reportCompetitionValidator),
    sheetSnapshots: v.array(eventScheduleSnapshotValidator),
    wcaSnapshots: v.array(wcaEventSnapshotValidator),
  }),
  handler: async (ctx, args) => {
    const competitions = await loadReportCompetitions(
      ctx,
      args.wcaCompetitionIds
    )

    const sheetIds = new Set<string>()
    const wcaIds = new Set<string>(args.wcaCompetitionIds)
    for (const competition of competitions) {
      if (competition.sheet !== null) {
        sheetIds.add(competition.sheet.sheetId)
      }
      if (competition.wcaCompetitionId !== null) {
        wcaIds.add(competition.wcaCompetitionId)
      }
    }

    const [sheetSnapshotRows, wcaSnapshotRows] = await Promise.all([
      Promise.all(
        [...sheetIds].map((sheetId) =>
          ctx.db
            .query("eventScheduleSnapshots")
            .withIndex("by_sheetId", (q) => q.eq("sheetId", sheetId))
            .unique()
        )
      ),
      Promise.all(
        [...wcaIds].map((wcaCompetitionId) =>
          ctx.db
            .query("wcaEventSnapshots")
            .withIndex("by_wcaCompetitionId", (q) =>
              q.eq("wcaCompetitionId", wcaCompetitionId)
            )
            .unique()
        )
      ),
    ])

    return {
      competitions,
      sheetSnapshots: sheetSnapshotRows
        .filter((snapshot) => snapshot !== null)
        .map(({ sheetId, events, fetchedAt }) => ({
          sheetId,
          events,
          fetchedAt,
        })),
      wcaSnapshots: wcaSnapshotRows
        .filter((snapshot) => snapshot !== null)
        .map(({ wcaCompetitionId, events, fetchedAt }) => ({
          wcaCompetitionId,
          events,
          fetchedAt,
        })),
    }
  },
})
