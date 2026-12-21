import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyMedia,
  EmptyDescription,
} from "@/components/ui/empty"
import {
  ItemGroup,
  Item,
  ItemTitle,
  ItemActions,
  ItemContent,
  ItemDescription,
} from "@/components/ui/item"
import { useState } from "react"
import { ArrowRight, Gavel } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { formatDateRange, todayInConfiguredTimeZone } from "@/lib/format/dates"
import { SponsorInlineLoading } from "../../components/sponsor-ui"
import { AuctionTable } from "./auction-table"
import { filterAuctionsBySearch } from "../sponsorship-admin-derivations"
import {
  useSponsorshipAdminNavigation,
  useSponsorshipEditorNavigation,
} from "../use-sponsorship-admin-search"
import {
  useSponsors,
  useSponsorshipAuctionsForManager,
  useSponsorshipCompetitionsForManager,
} from "../../hooks/use-sponsorship"

const priority = { active: 0, scheduled: 1, draft: 2, closed: 3 }

export function OpenAuctionsListCard() {
  const [query, setQuery] = useState("")
  const { auctions, isLoading } = useSponsorshipAuctionsForManager()
  const { openEditAuction } = useSponsorshipEditorNavigation()
  const open = auctions
    .filter((row) => row.state !== "closed")
    .sort(
      (a, b) =>
        priority[a.state] - priority[b.state] ||
        (a.state === "active" ? a.endsAt - b.endsAt : a.startsAt - b.startsAt)
    )
  const rows = open.length > 1 ? filterAuctionsBySearch(open, query) : open
  if (isLoading) return <SponsorInlineLoading />
  if (open.length === 0) return <AuctionQuickStart />
  return (
    <div className="space-y-3">
      {open.length > 1 ? (
        <Input
          aria-label="Search auctions"
          placeholder="Search auctions"
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
          }}
          className="max-w-sm"
        />
      ) : null}
      {rows.length ? (
        <AuctionTable
          rows={rows}
          onSelect={(row) => {
            openEditAuction(row.id)
          }}
        />
      ) : (
        <p className="text-muted-foreground">No matching auctions.</p>
      )}
    </div>
  )
}

function AuctionQuickStart() {
  const { competitions, isLoading } = useSponsorshipCompetitionsForManager()
  const { sponsors, isLoading: loadingSponsors } = useSponsors()
  const { openCreateAuction } = useSponsorshipEditorNavigation()
  const { setTab } = useSponsorshipAdminNavigation()
  if (isLoading || loadingSponsors) return <SponsorInlineLoading />
  const hasSponsors = sponsors.some((row) => row.active)
  const today = todayInConfiguredTimeZone()
  const upcoming = competitions
    .filter(
      (row) =>
        row.compEnd >= today &&
        (row.sponsorPropertyStatus === "none" ||
          row.sponsorPropertyStatus === "not_offered")
    )
    .sort((a, b) => a.compStart.localeCompare(b.compStart))
    .slice(0, 5)
  if (hasSponsors && upcoming.length > 0)
    return (
      <section className="space-y-3">
        <h2 className="font-heading text-lg font-semibold">
          Upcoming competitions without a sponsor
        </h2>
        <ItemGroup>
          {upcoming.map((row) => (
            <Item role="listitem" variant="outline" key={row.id}>
              <ItemContent>
                <ItemTitle>{row.name}</ItemTitle>
                <ItemDescription>
                  {formatDateRange(row.compStart, row.compEnd)}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button
                  variant="outline"
                  aria-label={`Set up auction for ${row.name}`}
                  onClick={() => {
                    openCreateAuction(row.id)
                  }}
                >
                  Set up auction
                  <ArrowRight />
                </Button>
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
      </section>
    )
  return (
    <Empty className="border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Gavel />
        </EmptyMedia>
        <EmptyTitle>
          {hasSponsors ? "No open auctions" : "Add a sponsor to get started"}
        </EmptyTitle>
        {hasSponsors ? (
          <EmptyDescription>
            Create a new auction for a competition or a custom offering. You can
            save a draft before sending invitations.
          </EmptyDescription>
        ) : (
          <Button
            onClick={() => {
              setTab("sponsors")
            }}
          >
            Manage sponsors
            <ArrowRight />
          </Button>
        )}
      </EmptyHeader>
    </Empty>
  )
}
