import type { Id } from "@/convex/_generated/dataModel"
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server"
import { throwForbidden } from "@/convex/errors"
import {
  buildPrincipalForUserId,
  isDirector,
  requirePrincipal,
  type Principal,
} from "@/convex/permissions/principal"
import { canReadTarget } from "@/convex/access/target"
import type { CommentTargetRef } from "@/convex/utils"

type DbCtx = QueryCtx | MutationCtx

export async function requireCommentTargetRead(
  ctx: DbCtx,
  target: CommentTargetRef
): Promise<{ principal: Principal }> {
  const principal = await requirePrincipal(ctx)
  if (!(await canReadTarget(ctx, principal, target))) {
    throwForbidden("You do not have access to this.")
  }
  return { principal }
}

export function canModerateComments(principal: Principal): boolean {
  return isDirector(principal)
}

export async function canUserReadCommentTarget(
  ctx: DbCtx,
  userId: Id<"users">,
  target: CommentTargetRef
): Promise<boolean> {
  const principal = await buildPrincipalForUserId(ctx, userId)
  return principal !== null && (await canReadTarget(ctx, principal, target))
}

export async function filterMentionableUserIds(
  ctx: DbCtx,
  target: CommentTargetRef,
  userIds: readonly Id<"users">[]
): Promise<Id<"users">[]> {
  const readable = await Promise.all(
    userIds.map(async (userId) =>
      (await canUserReadCommentTarget(ctx, userId, target)) ? userId : null
    )
  )
  return readable.filter((userId) => userId !== null)
}
