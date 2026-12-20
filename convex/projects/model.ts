import type { Doc } from "@/convex/_generated/dataModel"
import type { QueryCtx } from "@/convex/_generated/server"
import type { createPublicUserReader } from "@/convex/users/queries"

export async function hydrateProjectMembers(
  ctx: QueryCtx,
  rows: Doc<"projectMembers">[],
  readUser: ReturnType<typeof createPublicUserReader>
) {
  const members = await Promise.all(
    rows.map(async (row) => {
      if (row.member.type === "users") {
        const user = await readUser(row.member.id)
        return user === null ? null : ({ ...user, type: "users" } as const)
      }

      const team = await ctx.db.get("teams", row.member.id)
      return team === null
        ? null
        : ({ _id: team._id, name: team.name, type: "teams" } as const)
    })
  )

  return members
    .filter((member) => member !== null)
    .sort((left, right) =>
      (left.name ?? "Unknown").localeCompare(right.name ?? "Unknown")
    )
}

export async function hydrateProjectCard(
  ctx: QueryCtx,
  project: Doc<"projects">
) {
  const phase =
    project.phaseId === null
      ? null
      : await ctx.db.get("phases", project.phaseId)

  return {
    _id: project._id,
    name: project.name,
    description: project.description,
    status: project.status,
    phaseName: phase?.name ?? null,
    phaseColor: phase?.color ?? null,
  }
}

export type ProjectCardSummary = Awaited<ReturnType<typeof hydrateProjectCard>>
