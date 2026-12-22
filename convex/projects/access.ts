import type { Doc, Id } from "@/convex/_generated/dataModel"
import { throwForbidden, throwNotFound } from "@/convex/errors"
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server"
import {
  isDirector,
  requirePrincipal,
  type Principal,
} from "@/convex/permissions/principal"
import { TEAM_NAMES } from "@/convex/permissions/shared"

type DbCtx = QueryCtx | MutationCtx
type ProjectScope = Doc<"projects">["scope"]
const MAX_PROJECT_MEMBERS_FOR_ACCESS = 100

export function isProjectLead(
  principal: Principal,
  project: Doc<"projects">
): boolean {
  return project.leadUserId === principal.userId
}

export async function listProjectMembers(
  ctx: DbCtx,
  projectId: Id<"projects">
) {
  const rows = await ctx.db
    .query("projectMembers")
    .withIndex("by_projectId_and_member_type_and_member_id", (q) =>
      q.eq("projectId", projectId)
    )
    .take(MAX_PROJECT_MEMBERS_FOR_ACCESS + 1)

  if (rows.length > MAX_PROJECT_MEMBERS_FOR_ACCESS) {
    throw new Error("Project has too many members to authorize.")
  }

  return rows
}

function hasScopeAccess(principal: Principal, scope: ProjectScope) {
  return (
    isDirector(principal) ||
    (scope.type === "global"
      ? principal.teamNames.includes(TEAM_NAMES.VOLUNTEER)
      : principal.teamIds.has(scope.id))
  )
}

export function projectAccess(
  principal: Principal,
  project: Doc<"projects">,
  members: Doc<"projectMembers">[]
) {
  const canUpdate =
    canManageProject(principal, project) ||
    members.some(({ member }) =>
      member.type === "users"
        ? member.id === principal.userId
        : principal.teamIds.has(member.id)
    )
  return {
    canUpdate,
    canRead: canUpdate || hasScopeAccess(principal, project.scope),
  }
}

export async function canReadProject(
  ctx: DbCtx,
  principal: Principal,
  project: Doc<"projects">
): Promise<boolean> {
  if (hasScopeAccess(principal, project.scope)) return true
  return await canUpdateProject(ctx, principal, project)
}

export async function canUpdateProject(
  ctx: DbCtx,
  principal: Principal,
  project: Doc<"projects">
): Promise<boolean> {
  if (canManageProject(principal, project)) return true
  return projectAccess(
    principal,
    project,
    await listProjectMembers(ctx, project._id)
  ).canUpdate
}

export function canManageProject(
  principal: Principal,
  project: Doc<"projects">
): boolean {
  return isDirector(principal) || isProjectLead(principal, project)
}

async function requireProject(
  ctx: DbCtx,
  id: Id<"projects">,
  allowed: (
    ctx: DbCtx,
    principal: Principal,
    project: Doc<"projects">
  ) => boolean | Promise<boolean>
) {
  const [principal, project] = await Promise.all([
    requirePrincipal(ctx),
    ctx.db.get("projects", id),
  ])
  if (!project) throwNotFound("Project not found")
  if (!(await allowed(ctx, principal, project))) throwForbidden()
  return { principal, project }
}

export function requireProjectForRead(ctx: DbCtx, id: Id<"projects">) {
  return requireProject(ctx, id, canReadProject)
}

export function requireProjectForUpdate(ctx: DbCtx, id: Id<"projects">) {
  return requireProject(ctx, id, canUpdateProject)
}

export function requireProjectForManage(ctx: DbCtx, id: Id<"projects">) {
  return requireProject(ctx, id, (_, principal, project) =>
    canManageProject(principal, project)
  )
}

export async function requireProjectCreateForScope(
  ctx: DbCtx,
  scope: ProjectScope
): Promise<Principal> {
  const principal = await requirePrincipal(ctx)
  if (!hasScopeAccess(principal, scope)) {
    throwForbidden("You do not have permission to create this project.")
  }
  return principal
}
