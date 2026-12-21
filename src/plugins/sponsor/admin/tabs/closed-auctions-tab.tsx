import { useState } from "react"
import { Input } from "@/components/ui/input"
import { TabsContent } from "@/components/ui/tabs"
import { AuctionTable } from "../components/auction-table"
import { SponsorInlineLoading } from "../../components/sponsor-ui"
import { useSponsorshipAuctionsForManager } from "../../hooks/use-sponsorship"
import { filterAuctionsBySearch } from "../sponsorship-admin-derivations"
import {
  useSponsorshipAdminNavigation,
  useSponsorshipAdminSearch,
} from "../use-sponsorship-admin-search"

export function ClosedAuctionsTab() {
  const [query, setQuery] = useState("")
  const { closedAuctionId } = useSponsorshipAdminSearch()
  const { setClosedAuctionId } = useSponsorshipAdminNavigation()
  const { auctions, isLoading } = useSponsorshipAuctionsForManager()
  const closed = auctions
    .filter((row) => row.state === "closed")
    .sort((a, b) => b.endsAt - a.endsAt)
  const rows =
    closed.length > 1 ? filterAuctionsBySearch(closed, query) : closed
  return (
    <TabsContent value="closed" className="space-y-3">
      {closed.length > 1 ? (
        <Input
          aria-label="Search results"
          placeholder="Search past auctions"
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
          }}
          className="max-w-sm"
        />
      ) : null}
      {isLoading ? (
        <SponsorInlineLoading />
      ) : rows.length ? (
        <AuctionTable
          rows={rows}
          selectedId={closedAuctionId}
          onSelect={(row) => {
            setClosedAuctionId(row.id === closedAuctionId ? null : row.id)
          }}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          {closed.length
            ? "No matching auctions."
            : "Results will appear here when an auction ends."}
        </p>
      )}
    </TabsContent>
  )
}
