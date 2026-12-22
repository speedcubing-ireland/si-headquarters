import { mutation } from "../_generated/server"
import { getPrincipalOrNull } from "@/convex/permissions/principal"
import type { Id, Doc } from "../_generated/dataModel"
import type { MutationCtx, QueryCtx } from "../_generated/server"
import { v } from "convex/values"
import { subscribableObjectRef } from "@/convex/subscriptions/validators"
import { canReadTarget } from "@/convex/access/target"
import { throwForbidden } from "@/convex/errors"

async function getSubscriptionRecordId(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
  object: Doc<"subscriptions">["object"]
) {
  const sub = await ctx.db
    .query("subscriptions")
    .withIndex("by_userId_and_object_type_and_object_id", (q) =>
      q
        .eq("userId", userId)
        .eq("object.type", object.type)
        .eq("object.id", object.id)
    )
    .unique()

  return sub?._id ?? null
}

export async function isWatchingObject(
  ctx: QueryCtx,
  userId: Id<"users">,
  object: Doc<"subscriptions">["object"]
) {
  return (await getSubscriptionRecordId(ctx, userId, object)) !== null
}

export const setSubscription = mutation({
  args: {
    object: subscribableObjectRef,
    subscribe: v.boolean(),
  },
  handler: async (ctx, args) => {
    const principal = await getPrincipalOrNull(ctx)
    if (principal === null) {
      return
    }
    if (!(await canReadTarget(ctx, principal, args.object))) throwForbidden()
    const userId = principal.userId

    const subId = await getSubscriptionRecordId(ctx, userId, args.object)

    if (!args.subscribe) {
      if (subId !== null) await ctx.db.delete("subscriptions", subId)
      return
    }

    if (subId !== null) return
    await ctx.db.insert("subscriptions", {
      userId,
      object: args.object,
    })
  },
})
