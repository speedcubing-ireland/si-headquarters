import { cachedReader, collectAll } from "@/convex/utils"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import { query } from "@/convex/_generated/server"
import { canPerform, requirePrincipal } from "@/convex/permissions/principal"
import { formatLocalDate } from "@/convex/competitions/dates"
import { isCompetitionCancelled } from "@/convex/competitions/lifecycle"
import {
  getSaturdayOfWeek,
  parseCompDateRange,
  saturdaysInYear,
  weekendLabel,
} from "@/convex/competitions/weekends"
import { phaseSnapshot, phaseSnapshotValidator } from "@/convex/phases/progress"
import { getCompetitionPeople } from "@/convex/competitions/queries"
import { createPublicUserReader } from "@/convex/users/queries"
import { publicUserValidator } from "@/convex/users/validators"
import { v, type Infer } from "convex/values"

const calendarCompetitionRow = v.object({
  kind: v.literal("competition"),
  _id: v.id("competitions"),
  name: v.string(),
  compDates: v.object({
    from: v.nullable(v.string()),
    to: v.nullable(v.string()),
  }),
  phase: phaseSnapshotValidator,
  cancelled: v.boolean(),
  compLead: v.union(publicUserValidator, v.null()),
  leadDelegate: v.union(publicUserValidator, v.null()),
  organisers: v.array(publicUserValidator),
})

const calendarWeekendRow = v.object({
  kind: v.literal("weekend"),
  weekendStart: v.string(),
  weekendLabel: v.string(),
  note: v.string(),
  announced: v.boolean(),
  reserved: v.boolean(),
})

export const calendarRowValidator = v.union(
  calendarCompetitionRow,
  calendarWeekendRow
)

export const listForYear = query({
  args: { year: v.number() },
  returns: v.object({
    rows: v.array(calendarRowValidator),
    unscheduledCount: v.number(),
  }),
  handler: async (ctx, args) => {
    const principal = await requirePrincipal(ctx)
    const [allCompetitions, slots] = await Promise.all([
      collectAll(ctx, "competitions"),
      ctx.db
        .query("competitionWeekendSlots")
        .withIndex("by_year_and_weekendStart", (q) => q.eq("year", args.year))
        .collect(),
    ])
    const weekends = new Map(
      saturdaysInYear(args.year).map((date) => [
        date,
        new Array<Doc<"competitions">>(),
      ])
    )
    const unscheduled: Doc<"competitions">[] = []
    for (const competition of allCompetitions) {
      if (!canPerform(principal, "read", "Competition", competition)) continue
      const { from, to } = competition.compDates
      const range = parseCompDateRange(from, to)
      if (range && range.start.getFullYear() !== args.year) continue
      const weekend =
        range && weekends.get(formatLocalDate(getSaturdayOfWeek(range.start)))
      const group = weekend ?? unscheduled
      group.push(competition)
    }

    const readUser = createPublicUserReader(ctx)
    const readPhase = cachedReader((id: Id<"phases">) =>
      ctx.db.get("phases", id)
    )
    async function competitionRow(
      competition: Doc<"competitions">
    ): Promise<Infer<typeof calendarCompetitionRow>> {
      const [phase, people] = await Promise.all([
        competition.phaseId !== null ? readPhase(competition.phaseId) : null,
        getCompetitionPeople(readUser, competition.people),
      ])
      return {
        kind: "competition",
        _id: competition._id,
        name: competition.name,
        compDates: competition.compDates,
        phase: phaseSnapshot(phase),
        cancelled: isCompetitionCancelled(competition),
        ...people,
      }
    }

    const slotByWeekend = new Map(
      slots.map((slot) => [slot.weekendStart, slot])
    )
    const rows: Promise<Infer<typeof calendarRowValidator>>[] = []
    for (const [weekendStart, competitions] of weekends) {
      if (competitions.length) {
        rows.push(...competitions.map(competitionRow))
        continue
      }
      const slot = slotByWeekend.get(weekendStart)
      rows.push(
        Promise.resolve({
          kind: "weekend",
          weekendStart,
          weekendLabel: weekendLabel(weekendStart),
          note: slot?.note ?? "",
          announced: slot?.announced ?? false,
          reserved: slot?.reserved ?? false,
        } as const)
      )
    }
    rows.push(...unscheduled.map(competitionRow))
    return {
      rows: await Promise.all(rows),
      unscheduledCount: unscheduled.length,
    }
  },
})
