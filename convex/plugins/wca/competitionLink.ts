import { v } from "convex/values"
import { DEFAULT_RESOURCE_KEYS } from "@/convex/integrations/constants"
import type { ObjectResourceRemovalPlugin } from "@/convex/integrations/objectResourcePlugin"
import {
  findObjectResource,
  upsertObjectLinkedResource,
} from "@/convex/integrations/objectResourcesModel"
import { internalMutation, type MutationCtx } from "@/convex/_generated/server"
import { clearLinkIssues } from "@/convex/plugins/wca/linkIssues"
import type { Doc, Id } from "@/convex/_generated/dataModel"

export const saveCompetitionLink = internalMutation({
  args: {
    competitionId: v.id("competitions"),
    wcaCompetitionId: v.string(),
    name: v.string(),
    url: v.string(),
  },
  returns: v.id("objectLinkedResources"),
  handler: async (ctx, args) => {
    const resourceId = await upsertObjectLinkedResource(ctx, {
      object: { type: "competitions", id: args.competitionId },
      resourceType: "wcaCompetition",
      resourceKey: DEFAULT_RESOURCE_KEYS.wcaCompetition,
      data: {
        resourceType: "wcaCompetition",
        wcaCompetitionId: args.wcaCompetitionId,
        name: args.name,
        url: args.url,
      },
    })
    await ctx.db.patch("competitions", args.competitionId, {
      wcaCompetitionId: args.wcaCompetitionId,
    })
    // `linkCompetition` has just checked the new id with the WCA, so any
    // broken-link issue belongs to the old link.
    await clearLinkIssues(ctx, args.competitionId)
    return resourceId
  },
})

function findWcaLink(
  ctx: Pick<MutationCtx, "db">,
  competitionId: Id<"competitions">
) {
  return findObjectResource(
    ctx,
    { type: "competitions", id: competitionId },
    "wcaCompetition",
    DEFAULT_RESOURCE_KEYS.wcaCompetition
  )
}

export const wcaObjectResourceRemovalPlugin: ObjectResourceRemovalPlugin = {
  id: "wca",
  removeObjectResource: async (ctx, resource) => {
    if (
      resource.object.type !== "competitions" ||
      resource.resourceKey !== DEFAULT_RESOURCE_KEYS.wcaCompetition ||
      resource.data.resourceType !== "wcaCompetition"
    ) {
      return false
    }
    const unlinked = await unlinkCompetitionIfWcaLinkMatches(
      ctx,
      resource.object.id,
      resource.data.wcaCompetitionId
    )
    return unlinked !== null
  },
}

export async function unlinkCompetitionIfWcaLinkMatches(
  ctx: MutationCtx,
  competitionId: Id<"competitions">,
  expectedWcaCompetitionId: string
): Promise<Doc<"competitions"> | null> {
  const competition = await ctx.db.get("competitions", competitionId)
  if (
    competition === null ||
    competition.wcaCompetitionId !== expectedWcaCompetitionId
  ) {
    return null
  }

  const linkedResource = await findWcaLink(ctx, competitionId)

  if (
    linkedResource !== null &&
    (linkedResource.data.resourceType !== "wcaCompetition" ||
      linkedResource.data.wcaCompetitionId !== expectedWcaCompetitionId)
  ) {
    return null
  }

  if (linkedResource !== null) {
    await ctx.db.delete("objectLinkedResources", linkedResource._id)
  }
  await ctx.db.patch("competitions", competitionId, {
    wcaCompetitionId: undefined,
    // `cancelledAt` means "the WCA says this is cancelled", so it cannot
    // outlive the link. Left set, it would hide the competition from the
    // dashboard with no WCA row left in the UI to clear it from.
    cancelledAt: undefined,
  })
  await clearLinkIssues(ctx, competitionId)
  return competition
}
