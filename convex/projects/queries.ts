import { isWatchingObject } from "@/convex/subscriptions/index"
import { projectScope } from "@/convex/projects/validators"
import { query, type QueryCtx } from "@/convex/_generated/server"
import type { Doc } from "@/convex/_generated/dataModel"
import { requirePrincipal } from "@/convex/permissions/principal"
import { createPublicUserReader } from "@/convex/users/queries"
import {
  canReadProject,
  projectAccess,
  listProjectMembers,
} from "@/convex/projects/access"
import {
  hydrateProjectCard,
  hydrateProjectMembers,
} from "@/convex/projects/model"
import { v } from "convex/values"

const MAX_PROJECT_CARDS = 200

type ProjectScope = Doc<"projects">["scope"]

async function listProjectsForScope(ctx: QueryCtx, scope: ProjectScope) {
  const projects = await ctx.db
    .query("projects")
    .withIndex("by_scope_type_and_scope_id", (q) =>
      scope.type === "global"
        ? q.eq("scope.type", "global")
        : q.eq("scope.type", "teams").eq("scope.id", scope.id)
    )
    .take(MAX_PROJECT_CARDS + 1)
  if (projects.length > MAX_PROJECT_CARDS)
    throw new Error("Too many projects to show at once.")
  return projects
}

export const listCards = query({
  args: { scope: projectScope },
  handler: async (ctx, { scope }) => {
    const [principal, projects, team] = await Promise.all([
      requirePrincipal(ctx),
      listProjectsForScope(ctx, scope),
      scope.type === "teams" ? ctx.db.get("teams", scope.id) : undefined,
    ])
    if (team === null) return []
    const cards = await Promise.all(
      projects.map(async (project) =>
        (await canReadProject(ctx, principal, project))
          ? hydrateProjectCard(ctx, project)
          : null
      )
    )
    return cards
      .filter((card) => card !== null)
      .sort((left, right) => left.name.localeCompare(right.name))
  },
})

export const getPageRoot = query({
  args: {
    id: v.id("projects"),
  },
  handler: async (ctx, args) => {
    const [principal, project, rows] = await Promise.all([
      requirePrincipal(ctx),
      ctx.db.get("projects", args.id),
      listProjectMembers(ctx, args.id),
    ])
    if (project === null) {
      return null
    }

    const { canRead, canUpdate } = projectAccess(principal, project, rows)
    if (!canRead) {
      return null
    }

    const readUser = createPublicUserReader(ctx)
    const [isWatching, phase, lead, members] = await Promise.all([
      isWatchingObject(ctx, principal.userId, {
        type: "projects",
        id: args.id,
      }),
      project.phaseId === null ? null : ctx.db.get("phases", project.phaseId),
      readUser(project.leadUserId),
      hydrateProjectMembers(ctx, rows, readUser),
    ])
    return {
      _id: project._id,
      name: project.name,
      description: project.description,
      status: project.status,
      workbenches: project.workbenches ?? [],
      scope: project.scope,
      leadUserId: project.leadUserId,
      phaseId: project.phaseId,
      canUpdate,
      isWatching,
      phase,
      lead,
      members,
    }
  },
})
