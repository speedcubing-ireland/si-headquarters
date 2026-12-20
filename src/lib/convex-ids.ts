import type { Id, TableNames } from "@/convex/_generated/dataModel"

const isId = <T extends TableNames>(v: string): v is Id<T> =>
  typeof v === "string" && v.length > 0

const requirer =
  <T extends TableNames>(t: T) =>
  (v: string) => {
    if (isId<T>(v)) return v
    throw new Error(`${t} ID required`)
  }

export const requireTaskId = requirer("tasks")
export const requireCompetitionId = requirer("competitions")
export const requireTeamId = requirer("teams")
export const requireProjectId = requirer("projects")

export function parseSponsorshipAuctionId(value: string) {
  return isId<"sponsorshipAuctions">(value) ? value : null
}

export const requireSponsorshipAuctionId = requirer("sponsorshipAuctions")
