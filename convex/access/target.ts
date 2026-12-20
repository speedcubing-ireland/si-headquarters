import type { Id } from "@/convex/_generated/dataModel"
import type { QueryCtx } from "@/convex/_generated/server"
import { canPerform, type Principal } from "@/convex/permissions/principal"
import { canReadProject } from "@/convex/projects/access"
import { canReadTask } from "@/convex/tasks/access"
import type { CommentTargetRef } from "@/convex/utils"

export async function readCompetition(
  ctx: QueryCtx,
  principal: Principal,
  id: Id<"competitions">
) {
  const competition = await ctx.db.get("competitions", id)
  return competition &&
    canPerform(principal, "read", "Competition", competition)
    ? competition
    : null
}

export async function canReadTarget(
  ctx: QueryCtx,
  principal: Principal,
  target: CommentTargetRef
) {
  switch (target.type) {
    case "tasks": {
      const task = await ctx.db.get("tasks", target.id)
      return task !== null && (await canReadTask(ctx, task, principal))
    }
    case "competitions":
      return (await readCompetition(ctx, principal, target.id)) !== null
    case "projects": {
      const project = await ctx.db.get("projects", target.id)
      return project !== null && (await canReadProject(ctx, principal, project))
    }
  }
}
