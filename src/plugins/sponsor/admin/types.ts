import type { ManagerView } from "./manager-types"

export type SponsorBidOutcomeDisplay =
  ManagerView["sponsorOutcomes"][number] & {
    sponsorName: string
  }

export type AdminSponsorshipTab =
  | "open"
  | "closed"
  | "sponsors"
  | "auctionTypes"
  | "auctionSettings"

export function isAdminSponsorshipTab(
  value: string
): value is AdminSponsorshipTab {
  return (
    value === "open" ||
    value === "closed" ||
    value === "sponsors" ||
    value === "auctionTypes" ||
    value === "auctionSettings"
  )
}
