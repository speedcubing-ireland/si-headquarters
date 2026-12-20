import { query } from "@/convex/_generated/server"
import { collectAll } from "@/convex/utils"
import {
  isDirector,
  requireCan,
  requirePrincipal,
  requireUserManagement,
} from "@/convex/permissions/principal"
import {
  isApplicationTeam,
  listMemberIdsForTeam,
  listAllApplicationTeamSummaries,
  toTeamSummary,
} from "@/convex/teams/model"
import { teamSummary } from "@/convex/teams/validators"
import { v } from "convex/values"

export const list = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("teams"),
      _creationTime: v.number(),
      name: v.string(),
      memberIds: v.array(v.id("users")),
    })
  ),
  handler: async (ctx) => {
    const principal = await requirePrincipal(ctx)
    requireCan(principal, "read", "Team")
    const teams = await collectAll(ctx, "teams")
    return await Promise.all(
      teams.map(async (team) => ({
        _id: team._id,
        _creationTime: team._creationTime,
        name: team.name,
        memberIds: await listMemberIdsForTeam(ctx, team._id),
      }))
    )
  },
})

export const listForTaskFilters = query({
  args: {},
  returns: v.array(teamSummary),
  handler: async (ctx) => {
    const principal = await requirePrincipal(ctx)
    requireCan(principal, "read", "Team")
    return await listAllApplicationTeamSummaries(ctx)
  },
})

export const getAccessible = query({
  args: { teamId: v.id("teams") },
  returns: v.union(teamSummary, v.null()),
  handler: async (ctx, args) => {
    const principal = await requirePrincipal(ctx)
    const team = await ctx.db.get("teams", args.teamId)
    if (team === null || !isApplicationTeam(team.name)) {
      return null
    }

    return isDirector(principal) || principal.teamIds.has(team._id)
      ? toTeamSummary(team)
      : null
  },
})

export const listForUserManagement = query({
  args: {},
  returns: v.array(teamSummary),
  handler: async (ctx) => {
    await requireUserManagement(ctx)
    const teams = await collectAll(ctx, "teams")
    return teams
      .map((team) => toTeamSummary(team))
      .sort((left, right) => left.name.localeCompare(right.name))
  },
})
