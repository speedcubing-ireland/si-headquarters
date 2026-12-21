import { createFileRoute } from "@tanstack/react-router"
import { AuctionCreateRoute } from "@/plugins/sponsor/admin/routes/auction-create-route"

export const Route = createFileRoute("/plugins/sponsorship_/auctions/new")({
  validateSearch: (search): { competitionId?: string } => ({
    competitionId:
      typeof search.competitionId === "string"
        ? search.competitionId
        : undefined,
  }),
  component: AuctionCreateRoute,
})
