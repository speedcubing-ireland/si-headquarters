import { getAuthUserId } from "@convex-dev/auth/server"
import { ConvexError } from "convex/values"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server"
import {
  can,
  TEAM_NAMES,
  isTeamName,
  type Action,
  type Permission,
  type Subject,
  type TeamName,
} from "@/convex/permissions/shared"
import { listTeamsForUser } from "@/convex/teams/model"

export interface Principal {
  userId: Id<"users">
  teamNames: TeamName[]
  teamIds: ReadonlySet<Id<"teams">>
}

type AuthCtx = QueryCtx | MutationCtx

const TEAM_GRANTS: Partial<Record<TeamName, readonly Permission[]>> = {
  [TEAM_NAMES.VOLUNTEER]: [
    { action: "manage", subject: "Competition" },
    { action: "read", subject: "Project" },
    { action: "create", subject: "Project" },
    { action: "read", subject: "Team" },
    { action: "read", subject: "User" },
    { action: "manage", subject: "Task" },
    { action: "access", subject: "SocialMediaDashboard" },
    { action: "access", subject: "EventsDashboard" },
  ],
  [TEAM_NAMES.DIRECTORS]: [
    { action: "manage", subject: "all" },
    { action: "manage", subject: "UserManagement" },
    { action: "access", subject: "SponsorPortalAdmin" },
  ],
  [TEAM_NAMES.COMPETITIONS]: [
    { action: "manage", subject: "Competition" },
    { action: "read", subject: "User" },
    { action: "access", subject: "Wca2fa" },
    { action: "access", subject: "EventsDashboard" },
    { action: "access", subject: "RefundsDashboard" },
  ],
  [TEAM_NAMES.DELEGATES]: [
    { action: "access", subject: "Wca2fa" },
    { action: "access", subject: "RefundsDashboard" },
  ],
  [TEAM_NAMES.FINANCE]: [{ action: "access", subject: "SponsorPortalAdmin" }],
  [TEAM_NAMES.SOCIAL_MEDIA]: [
    { action: "access", subject: "SocialMediaDashboard" },
  ],
}

function teamGrants(teamName: TeamName): readonly Permission[] {
  const grants: readonly Permission[] | undefined = TEAM_GRANTS[teamName]
  return grants ?? []
}

function hasTeam(principal: Principal, teamName: TeamName): boolean {
  return principal.teamNames.includes(teamName)
}

export function isDirector(principal: Principal): boolean {
  return hasTeam(principal, TEAM_NAMES.DIRECTORS)
}

function hasDirectGrant(
  principal: Principal,
  action: Action,
  subject: Subject
): boolean {
  return principal.teamNames.some((teamName) =>
    can(teamGrants(teamName), action, subject)
  )
}

function isCompetitionOrganiser(
  principal: Principal,
  competition: Doc<"competitions"> | undefined
): boolean {
  return competition?.people.organisers.includes(principal.userId) ?? false
}

export function isCompetitionSteward(
  principal: Principal,
  competition: Doc<"competitions"> | undefined
): boolean {
  if (competition === undefined) return false
  return (
    competition.people.compLead === principal.userId ||
    competition.people.leadDelegate === principal.userId
  )
}

export function canPerform(
  principal: Principal | null,
  action: Action,
  subject: Subject,
  competition?: Doc<"competitions">
): boolean {
  if (principal === null) {
    return false
  }

  if (hasDirectGrant(principal, action, subject)) {
    return true
  }

  return (
    subject === "Competition" &&
    (action === "read" || action === "update") &&
    (isCompetitionOrganiser(principal, competition) ||
      isCompetitionSteward(principal, competition))
  )
}

function throwForbidden(message: string): never {
  throw new ConvexError({
    code: "FORBIDDEN",
    message,
  })
}

export async function buildPrincipalForUserId(
  ctx: AuthCtx,
  userId: Id<"users">
): Promise<Principal | null> {
  return (await loadPrincipalContext(ctx, userId))?.principal ?? null
}

async function loadActiveUser(ctx: AuthCtx, userId: Id<"users">) {
  const user = await ctx.db.get("users", userId)
  return user?.disabled === true ? null : user
}

async function loadPrincipalContext(ctx: AuthCtx, userId: Id<"users">) {
  const [user, teams] = await Promise.all([
    loadActiveUser(ctx, userId),
    listTeamsForUser(ctx, userId),
  ])
  if (!user) return null
  const principal: Principal = {
    userId,
    teamIds: new Set(teams.map((team) => team._id)),
    teamNames: teams.map((team) => team.name).filter(isTeamName),
  }
  return { principal, user, teams }
}

export async function getCurrentPrincipalContext(ctx: AuthCtx) {
  const userId = await getAuthUserId(ctx)
  return userId === null ? null : await loadPrincipalContext(ctx, userId)
}

export async function getPrincipalOrNull(
  ctx: AuthCtx
): Promise<Principal | null> {
  return (await getCurrentPrincipalContext(ctx))?.principal ?? null
}

export async function requirePrincipalContext(ctx: AuthCtx) {
  const context = await getCurrentPrincipalContext(ctx)
  if (context === null) {
    throw new ConvexError({
      code: "UNAUTHENTICATED",
      message: "Authentication required",
    })
  }
  return context
}

export async function requirePrincipal(ctx: AuthCtx): Promise<Principal> {
  return (await requirePrincipalContext(ctx)).principal
}

export async function requireActiveUserId(ctx: AuthCtx): Promise<Id<"users">> {
  const userId = await getAuthUserId(ctx)
  if (userId === null || !(await loadActiveUser(ctx, userId))) {
    throw new ConvexError({
      code: "UNAUTHENTICATED",
      message: "Authentication required",
    })
  }
  return userId
}

export function requireCan(
  principal: Principal,
  action: Action,
  subject: Subject,
  competition?: Doc<"competitions">,
  message?: string
): void {
  if (!canPerform(principal, action, subject, competition)) {
    throwForbidden(
      message ?? "You do not have permission to perform this action."
    )
  }
}

export async function requireTaskManagement(ctx: AuthCtx): Promise<Principal> {
  const principal = await requirePrincipal(ctx)
  requireCan(principal, "manage", "Task")
  return principal
}

export async function requireCompetitionManagement(
  ctx: AuthCtx
): Promise<Principal> {
  const principal = await requirePrincipal(ctx)
  requireCan(principal, "manage", "Competition")
  return principal
}

export async function requireUserManagement(
  ctx: AuthCtx
): Promise<Id<"users">> {
  const principal = await requirePrincipal(ctx)
  requireCan(principal, "manage", "UserManagement")
  return principal.userId
}

export async function requireDirector(ctx: AuthCtx): Promise<Id<"users">> {
  const principal = await requirePrincipal(ctx)
  if (!hasTeam(principal, TEAM_NAMES.DIRECTORS)) {
    throwForbidden("Directors only.")
  }
  return principal.userId
}

export async function requireSponsorPortalAdmin(
  ctx: AuthCtx
): Promise<Id<"users">> {
  const principal = await requirePrincipal(ctx)
  requireCan(
    principal,
    "access",
    "SponsorPortalAdmin",
    undefined,
    "Directors or Finance Team only."
  )
  return principal.userId
}

export function canAccessSponsorPortalAdminForUser(
  principal: Principal | null
): boolean {
  return canPerform(principal, "access", "SponsorPortalAdmin")
}

export async function requireWca2faAccess(ctx: AuthCtx): Promise<Id<"users">> {
  const principal = await requirePrincipal(ctx)
  requireCan(
    principal,
    "access",
    "Wca2fa",
    undefined,
    "Directors, Delegates, or Competitions Team members only."
  )
  return principal.userId
}

export async function requireSocialMediaDashboardAccess(
  ctx: AuthCtx
): Promise<Id<"users">> {
  const principal = await requirePrincipal(ctx)
  requireCan(
    principal,
    "access",
    "SocialMediaDashboard",
    undefined,
    "Social Media Dashboard access required."
  )
  return principal.userId
}

export async function requireRefundsAccess(ctx: AuthCtx): Promise<Id<"users">> {
  const principal = await requirePrincipal(ctx)
  requireCan(
    principal,
    "access",
    "RefundsDashboard",
    undefined,
    "Directors, Delegates, or Competitions Team members only."
  )
  return principal.userId
}

export async function requireEventsDashboardAccess(
  ctx: AuthCtx
): Promise<Id<"users">> {
  const principal = await requirePrincipal(ctx)
  requireCan(
    principal,
    "access",
    "EventsDashboard",
    undefined,
    "Events dashboard access required."
  )
  return principal.userId
}

export function permissionsFor(
  principal: Pick<Principal, "teamNames">
): Permission[] {
  const permissions = new Map<string, Permission>()
  for (const teamName of principal.teamNames) {
    for (const permission of teamGrants(teamName)) {
      permissions.set(`${permission.action}:${permission.subject}`, permission)
    }
  }
  return [...permissions.values()]
}
