import { isWatchingObject } from "@/convex/subscriptions/index"
import type { Doc } from "@/convex/_generated/dataModel"
import { query } from "@/convex/_generated/server"
import {
  isDirector,
  requireCan,
  requirePrincipal,
} from "@/convex/permissions/principal"
import { createPublicUserReader } from "@/convex/users/queries"
import { v } from "convex/values"

export async function getCompetitionPeople(
  readUser: ReturnType<typeof createPublicUserReader>,
  people: Doc<"competitions">["people"]
) {
  const [compLead, leadDelegate, ...organisers] = await Promise.all([
    readUser(people.compLead),
    readUser(people.leadDelegate),
    ...people.organisers.map(readUser),
  ])
  return {
    compLead,
    leadDelegate,
    organisers: organisers.filter((user) => user !== null),
  }
}

export const getPageRoot = query({
  args: {
    id: v.id("competitions"),
  },
  handler: async (ctx, args) => {
    const [principal, competition] = await Promise.all([
      requirePrincipal(ctx),
      ctx.db.get("competitions", args.id),
    ])
    if (competition === null) {
      return null
    }
    requireCan(principal, "read", "Competition", competition)
    const [isWatching, phase, peopleDetails] = await Promise.all([
      isWatchingObject(ctx, principal.userId, {
        type: "competitions",
        id: args.id,
      }),
      competition.phaseId !== null
        ? ctx.db.get("phases", competition.phaseId)
        : null,
      getCompetitionPeople(createPublicUserReader(ctx), competition.people),
    ])
    return {
      ...competition,
      isWatching,
      phase,
      peopleDetails,
      canDelete: isDirector(principal),
    }
  },
})
