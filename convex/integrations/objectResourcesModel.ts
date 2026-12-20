import { ConvexError, v } from "convex/values"
import type { Id } from "@/convex/_generated/dataModel"
import { internalMutation } from "@/convex/_generated/server"
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server"
import { DEFAULT_RESOURCE_KEYS } from "@/convex/integrations/constants"
import {
  linkedResourceData,
  linkedResourceType,
  type LinkedResourceData,
  type LinkedResourceType,
} from "@/convex/integrations/validators"
import {
  competitionOrProjectRef,
  type CompetitionOrProjectRef,
} from "@/convex/utils"

export function findObjectResource(
  ctx: Pick<QueryCtx, "db">,
  object: CompetitionOrProjectRef,
  resourceType: LinkedResourceType,
  resourceKey: string
) {
  return ctx.db
    .query("objectLinkedResources")
    .withIndex(
      "by_object_type_and_object_id_and_resourceType_and_resourceKey",
      (q) =>
        q
          .eq("object.type", object.type)
          .eq("object.id", object.id)
          .eq("resourceType", resourceType)
          .eq("resourceKey", resourceKey)
    )
    .unique()
}

export async function getLinkedWcaCompetition(
  ctx: Pick<QueryCtx, "db">,
  competitionId: Id<"competitions"> | null
): Promise<{ id: string; url: string; name: string } | null> {
  if (competitionId === null) return null
  const link = await findObjectResource(
    ctx,
    { type: "competitions", id: competitionId },
    "wcaCompetition",
    DEFAULT_RESOURCE_KEYS.wcaCompetition
  )
  return link?.data.resourceType === "wcaCompetition"
    ? {
        id: link.data.wcaCompetitionId,
        url: link.data.url,
        name: link.data.name,
      }
    : null
}

export async function getLinkedWcaCompetitionId(
  ctx: Pick<QueryCtx, "db">,
  competitionId: Id<"competitions"> | null
): Promise<string | null> {
  return (await getLinkedWcaCompetition(ctx, competitionId))?.id ?? null
}

export async function upsertObjectLinkedResource(
  ctx: Pick<MutationCtx, "db">,
  args: {
    object: CompetitionOrProjectRef
    resourceType: LinkedResourceType
    resourceKey: string
    data: LinkedResourceData
  }
): Promise<Id<"objectLinkedResources">> {
  const existing = await findObjectResource(
    ctx,
    args.object,
    args.resourceType,
    args.resourceKey
  )

  const row = {
    object: args.object,
    resourceType: args.resourceType,
    resourceKey: args.resourceKey,
    data: args.data,
  }

  if (existing !== null) {
    await ctx.db.patch("objectLinkedResources", existing._id, row)
    return existing._id
  }
  return await ctx.db.insert("objectLinkedResources", row)
}

export const upsertResource = internalMutation({
  args: {
    object: competitionOrProjectRef,
    resourceType: linkedResourceType,
    resourceKey: v.string(),
    data: linkedResourceData,
  },
  returns: v.id("objectLinkedResources"),
  handler: async (ctx, args) => {
    if (args.data.resourceType !== args.resourceType) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Resource data type does not match resourceType.",
      })
    }

    return await upsertObjectLinkedResource(ctx, args)
  },
})
