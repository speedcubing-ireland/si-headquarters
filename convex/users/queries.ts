import { cachedReader, collectAll, normalizeIds } from "@/convex/utils"
import { query, type QueryCtx } from "@/convex/_generated/server"
import {
  canPerform,
  getCurrentPrincipalContext,
  permissionsFor,
  requireCan,
  requirePrincipal,
  requireUserManagement,
} from "@/convex/permissions/principal"
import {
  applicationTeams,
  toTeamSummary,
  buildTeamSummariesByUserId,
  getTeamByName,
  listTeamSummariesForUser,
} from "@/convex/teams/model"
import {
  resolveTeamSidebarPages,
  teamNavigationSummary,
} from "@/convex/teams/validators"
import {
  TEAM_NAMES,
  teamNameValidator,
  permissionValidator,
} from "@/convex/permissions/shared"
import { resolveUserAvatarUrl } from "@/convex/users/avatar"
import { toAdminUserSummary } from "@/convex/users/adminModel"
import {
  adminUserSummaryValidator,
  publicUserValidator,
  type PublicUser,
} from "./validators"
import { v } from "convex/values"
import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server"
import { commentTargetRef, type CommentTargetRef } from "@/convex/utils"
import {
  canManageTaskWithRoots,
  requireTaskManageAccess,
  requireTaskReadAccess,
} from "@/convex/tasks/access"
import { concreteAssigneeIds } from "@/convex/tasks/assignees"
import { canUpdateProject } from "@/convex/projects/access"
import {
  requireScopedObjectForRead,
  requireScopedObjectForUpdate,
} from "@/convex/access/scopedObject"
import type { Doc, Id } from "../_generated/dataModel"

export function toPublicUser(
  user: Pick<
    Doc<"users">,
    "_id" | "name" | "image" | "discordUserId" | "discordAvatarHash"
  >
): PublicUser {
  return {
    _id: user._id,
    name: user.name,
    image: resolveUserAvatarUrl(user) ?? user.image,
  }
}

export async function getPublicUser(
  ctx: QueryCtx,
  userId: Id<"users"> | null
): Promise<PublicUser | null> {
  if (userId === null) return null

  const user = await ctx.db.get("users", userId)
  return user ? toPublicUser(user) : null
}

export function createPublicUserReader(ctx: QueryCtx) {
  return cachedReader((id: Id<"users"> | null) => getPublicUser(ctx, id))
}

export async function getPublicUsers(
  ctx: QueryCtx,
  userIds: Id<"users">[]
): Promise<PublicUser[]> {
  const users = await Promise.all(userIds.map(createPublicUserReader(ctx)))
  return users.filter((user) => user !== null)
}

async function getEnabledPublicUsers(
  ctx: QueryCtx,
  ids: Iterable<Id<"users">>
) {
  const users = await Promise.all(
    [...new Set(ids)].map((id) => ctx.db.get("users", id))
  )
  return users.flatMap((user) =>
    user === null || user.disabled === true ? [] : [toPublicUser(user)]
  )
}

async function requireSelectorEditAccess(
  ctx: QueryCtx,
  scope: CommentTargetRef | undefined
) {
  if (scope === undefined) {
    const principal = await requirePrincipal(ctx)
    requireCan(principal, "read", "User")
    return { principal, competition: null }
  }
  if (scope.type === "tasks") {
    const { principal, rootCompetition } = await requireTaskManageAccess(
      ctx,
      scope.id
    )
    return { principal, competition: rootCompetition }
  }
  const { principal, doc } = await requireScopedObjectForUpdate(ctx, scope)
  return { principal, competition: "people" in doc ? doc : null }
}

async function readableSelectedIds(
  ctx: QueryCtx,
  scope: CommentTargetRef | undefined,
  ids: Id<"users">[]
): Promise<Id<"users">[]> {
  if (scope === undefined) {
    requireCan(await requirePrincipal(ctx), "read", "User")
    return ids
  }
  if (scope.type === "tasks") {
    const access = await requireTaskReadAccess(ctx, scope.id)
    if (
      canPerform(access.principal, "read", "User") ||
      (await canManageTaskWithRoots(ctx, access.principal, access))
    )
      return ids
    const referenced = new Set(concreteAssigneeIds(access.task.assigneeIds))
    if (access.task.owner?.type === "users")
      referenced.add(access.task.owner.id)
    return ids.filter((id) => referenced.has(id))
  }
  const { principal, doc } = await requireScopedObjectForRead(ctx, scope)
  if (canPerform(principal, "read", "User")) return ids
  if ("people" in doc) {
    if (canPerform(principal, "update", "Competition", doc)) return ids
    const { compLead, leadDelegate, organisers } = doc.people
    const referenced = new Set([compLead, leadDelegate, ...organisers])
    return ids.filter((id) => referenced.has(id))
  }
  if (await canUpdateProject(ctx, principal, doc)) return ids
  const readable = await Promise.all(
    ids.map(async (id) => {
      if (id === doc.leadUserId) return id
      const member = await ctx.db
        .query("projectMembers")
        .withIndex("by_projectId_and_member_type_and_member_id", (q) =>
          q
            .eq("projectId", doc._id)
            .eq("member.type", "users")
            .eq("member.id", id)
        )
        .first()
      return member === null ? null : id
    })
  )
  return readable.filter((id) => id !== null)
}

export const list = query({
  args: {
    scope: v.optional(commentTargetRef),
    teamName: v.optional(teamNameValidator),
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(publicUserValidator),
  handler: async (ctx, args) => {
    const { principal } = await requireSelectorEditAccess(ctx, args.scope)
    const team = await getTeamByName(ctx, args.teamName ?? TEAM_NAMES.VOLUNTEER)
    const memberships =
      team === null
        ? { page: [], isDone: true, continueCursor: "" }
        : await ctx.db
            .query("teamMemberships")
            .withIndex("by_teamId_and_userId", (q) => q.eq("teamId", team._id))
            .paginate({
              ...args.paginationOpts,
              numItems: Math.min(args.paginationOpts.numItems, 100),
            })
    const ids = new Set(memberships.page.map((membership) => membership.userId))
    if (
      args.paginationOpts.cursor === null &&
      team !== null &&
      principal.teamIds.has(team._id)
    ) {
      ids.add(principal.userId)
    }
    return {
      ...memberships,
      page: await getEnabledPublicUsers(ctx, ids),
    }
  },
})

export const listScopeOrganisers = query({
  args: { scope: commentTargetRef },
  returns: v.array(publicUserValidator),
  handler: async (ctx, { scope }) => {
    const { competition } = await requireSelectorEditAccess(ctx, scope)
    return await getEnabledPublicUsers(
      ctx,
      competition?.people.organisers ?? []
    )
  },
})

export const getSelected = query({
  args: { userIds: v.array(v.string()), scope: v.optional(commentTargetRef) },
  returns: v.array(publicUserValidator),
  handler: async (ctx, args) => {
    const ids = normalizeIds(ctx, "users", args.userIds)
    const readable = await readableSelectedIds(ctx, args.scope, ids)
    return await getPublicUsers(ctx, readable)
  },
})

export const listForAdmin = query({
  args: {},
  returns: v.array(adminUserSummaryValidator),
  handler: async (ctx) => {
    await requireUserManagement(ctx)
    const [users, teamsByUserId] = await Promise.all([
      collectAll(ctx, "users"),
      buildTeamSummariesByUserId(ctx),
    ])

    return users.map((user) =>
      toAdminUserSummary(user, teamsByUserId.get(user._id) ?? [])
    )
  },
})

export const getForAdmin = query({
  args: {
    userId: v.id("users"),
  },
  returns: v.union(adminUserSummaryValidator, v.null()),
  handler: async (ctx, args) => {
    await requireUserManagement(ctx)
    const user = await ctx.db.get("users", args.userId)
    if (user === null) {
      return null
    }
    const teams = await listTeamSummariesForUser(ctx, user._id)
    return toAdminUserSummary(user, teams)
  },
})

export const currentSession = query({
  args: {},
  returns: v.union(
    v.null(),
    v.object({
      user: v.object({
        ...publicUserValidator.fields,
        email: v.optional(v.string()),
      }),
      permissions: v.array(permissionValidator),
      teams: v.array(teamNavigationSummary),
    })
  ),
  handler: async (ctx) => {
    const session = await getCurrentPrincipalContext(ctx)
    if (!session) return null
    const { user, teams, principal } = session
    return {
      user: { ...toPublicUser(user), email: user.email },
      permissions: permissionsFor(principal),
      teams: applicationTeams(teams).map((team) => ({
        ...toTeamSummary(team),
        sidebarPages: resolveTeamSidebarPages(team),
      })),
    }
  },
})
