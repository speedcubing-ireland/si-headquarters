import { v } from "convex/values"
import type { Id } from "@/convex/_generated/dataModel"
import { query, type QueryCtx } from "@/convex/_generated/server"
import { requireScopedObjectForRead } from "@/convex/access/scopedObject"
import {
  objectUpdateRow,
  reactionCountValidator,
} from "@/convex/updates/validators"
import { competitionOrProjectRef } from "@/convex/utils"
import { reactions } from "@/convex/reactions"
import { getPublicUser } from "@/convex/users/queries"
import { publicUserValidator } from "@/convex/users/validators"
import { getCurrentUpdateForObject } from "@/convex/updates/model"

export const getCurrent = query({
  args: {
    object: competitionOrProjectRef,
  },
  returns: v.object({
    update: v.union(objectUpdateRow, v.null()),
    author: v.union(publicUserValidator, v.null()),
    reactionCounts: v.array(reactionCountValidator),
  }),
  handler: async (ctx, args) => {
    const { principal } = await requireScopedObjectForRead(ctx, args.object)
    const update = await getCurrentUpdateForObject(ctx, args.object)
    if (!update) return { update: null, author: null, reactionCounts: [] }
    const [author, reactionCounts] = await Promise.all([
      getPublicUser(ctx, update.authorId),
      loadReactionCounts(ctx, update._id, principal.userId),
    ])
    return { update, author, reactionCounts }
  },
})

async function loadReactionCounts(
  ctx: QueryCtx,
  updateId: Id<"objectUpdates">,
  userId: Id<"users">
) {
  const [counts, selectedReactions] = await Promise.all([
    reactions.getCounts(ctx, updateId),
    reactions.getUserReactions(ctx, updateId, userId),
  ])
  const selectedEmojis = new Set(selectedReactions)

  return counts.map(({ label, count }) => ({
    emoji: label,
    count,
    selected: selectedEmojis.has(label),
  }))
}
