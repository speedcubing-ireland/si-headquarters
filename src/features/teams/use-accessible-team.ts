import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { useCurrentSession } from "@/features/auth/ability"
import { useQuery } from "convex/react"

export function useAccessibleTeam(teamId: Id<"teams"> | undefined) {
  const session = useCurrentSession()
  const memberTeam = session?.teams.find((team) => team._id === teamId)
  const otherTeam = useQuery(
    api.teams.queries.getAccessible,
    teamId !== undefined && session && !memberTeam ? { teamId } : "skip"
  )
  return session === null ? null : (memberTeam ?? otherTeam)
}
