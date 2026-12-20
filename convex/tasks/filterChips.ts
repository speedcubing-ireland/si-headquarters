import type { Id } from "@/convex/_generated/dataModel"
import { query } from "@/convex/_generated/server"
import { canPerform, requirePrincipal } from "@/convex/permissions/principal"
import { toTeamSummary } from "@/convex/teams/model"
import { teamSummary } from "@/convex/teams/validators"
import {
  canReadTarget,
  readCompetition as getCompetitionForRead,
} from "@/convex/access/target"
import { cachedReader, normalizeIds } from "@/convex/utils"
import { taskViewLabel, toTaskViewLabel } from "@/convex/tasks/view"
import { getPublicUsers } from "@/convex/users/queries"
import { publicUserValidator } from "@/convex/users/validators"
import { v } from "convex/values"

export const resolveEntities = query({
  args: {
    userIds: v.array(v.string()),
    teamIds: v.array(v.string()),
    labelIds: v.array(v.string()),
    competitionIds: v.array(v.string()),
    phaseIds: v.array(v.string()),
  },
  returns: v.object({
    users: v.array(publicUserValidator),
    teams: v.array(teamSummary),
    labels: v.array(taskViewLabel),
    competitions: v.array(
      v.object({ _id: v.id("competitions"), name: v.string() })
    ),
    phases: v.array(v.object({ _id: v.id("phases"), name: v.string() })),
  }),
  handler: async (ctx, args) => {
    const principal = await requirePrincipal(ctx)
    const canReadUsers = canPerform(principal, "read", "User")
    const canReadTeams = canPerform(principal, "read", "Team")
    const userIds = normalizeIds(ctx, "users", args.userIds).filter(
      (id) => canReadUsers || id === principal.userId
    )
    const teamIds = normalizeIds(ctx, "teams", args.teamIds).filter(
      (id) => canReadTeams || principal.teamIds.has(id)
    )
    const labelIds = normalizeIds(ctx, "taskLabels", args.labelIds)
    const competitionIds = normalizeIds(
      ctx,
      "competitions",
      args.competitionIds
    )
    const phaseIds = normalizeIds(ctx, "phases", args.phaseIds)

    const readCompetition = cachedReader((id: Id<"competitions">) =>
      getCompetitionForRead(ctx, principal, id)
    )
    const canReadProject = cachedReader((id: Id<"projects">) =>
      canReadTarget(ctx, principal, { type: "projects", id })
    )
    async function readPhase(id: Id<"phases">) {
      const phase = await ctx.db.get("phases", id)
      if (!phase) return null
      const { owner } = phase
      const readable =
        owner.type === "competitions"
          ? (await readCompetition(owner.id)) !== null
          : await canReadProject(owner.id)
      return readable ? phase : null
    }
    const [users, teams, labels, competitions, phases] = await Promise.all([
      getPublicUsers(ctx, userIds),
      Promise.all(teamIds.map((id) => ctx.db.get("teams", id))),
      Promise.all(labelIds.map((id) => ctx.db.get("taskLabels", id))),
      Promise.all(competitionIds.map(readCompetition)),
      Promise.all(phaseIds.map(readPhase)),
    ])

    return {
      users,
      teams: teams.filter((team) => team !== null).map(toTeamSummary),
      labels: labels.filter((label) => label !== null).map(toTaskViewLabel),
      competitions: competitions
        .filter((comp) => comp !== null)
        .map((comp) => ({ _id: comp._id, name: comp.name })),
      phases: phases
        .filter((phase) => phase !== null)
        .map((phase) => ({ _id: phase._id, name: phase.name })),
    }
  },
})
