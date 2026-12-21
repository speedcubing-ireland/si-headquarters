import { Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

import { ClosedAuctionsTab } from "@/plugins/sponsor/admin/tabs/closed-auctions-tab"
import { OpenAuctionsTab } from "@/plugins/sponsor/admin/tabs/open-auctions-tab"
import { AuctionTypesTab } from "@/plugins/sponsor/admin/tabs/auction-types-tab"
import { AuctionSettingsTab } from "@/plugins/sponsor/admin/tabs/auction-settings-tab"
import { SponsorsTab } from "@/plugins/sponsor/admin/tabs/sponsors-tab"
import {
  isAdminSponsorshipTab,
  type AdminSponsorshipTab,
} from "@/plugins/sponsor/admin/types"
import {
  useSponsorshipAdminNavigation,
  useSponsorshipEditorNavigation,
} from "@/plugins/sponsor/admin/use-sponsorship-admin-search"

export function SponsorshipAdminContent({
  activeTab,
}: {
  activeTab: AdminSponsorshipTab
}) {
  const { setTab } = useSponsorshipAdminNavigation()

  const { openCreateAuction } = useSponsorshipEditorNavigation()
  return (
    <Tabs
      value={activeTab}
      onValueChange={(value) => {
        if (isAdminSponsorshipTab(value)) {
          setTab(value)
        }
      }}
      className="gap-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsList
          variant="line"
          className="h-auto! max-w-full flex-wrap justify-start gap-x-3"
        >
          <TabsTrigger value="open">Auctions</TabsTrigger>
          <TabsTrigger value="closed">Results</TabsTrigger>
          <TabsTrigger value="sponsors">Sponsors</TabsTrigger>
          <TabsTrigger value="auctionTypes">Auction guide</TabsTrigger>
          <TabsTrigger value="auctionSettings">Settings</TabsTrigger>
        </TabsList>
        {activeTab === "open" || activeTab === "closed" ? (
          <Button
            onClick={() => {
              openCreateAuction()
            }}
          >
            <Plus />
            New auction
          </Button>
        ) : null}
      </div>

      <OpenAuctionsTab />
      <ClosedAuctionsTab />

      <TabsContent value="sponsors" className="space-y-4">
        <SponsorsTab />
      </TabsContent>

      <TabsContent value="auctionTypes" className="space-y-4">
        <AuctionTypesTab />
      </TabsContent>

      <TabsContent value="auctionSettings" className="space-y-4">
        <AuctionSettingsTab />
      </TabsContent>
    </Tabs>
  )
}
