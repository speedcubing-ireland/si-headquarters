import { useState } from "react"
import { toast } from "sonner"
import type { Id } from "@/convex/_generated/dataModel"
import { useSponsorshipAuctionMutations } from "../../hooks/use-sponsorship"

export function useAuctionLifecycleActions() {
  const {
    refreshCompetitionSnapshot,
    startAuction,
    closeAuction,
    deleteBeforeOpen,
  } = useSponsorshipAuctionMutations()
  const [busy, setBusy] = useState(false)
  const refresh = async (id: Id<"sponsorshipAuctions">) => {
    const result = await refreshCompetitionSnapshot(id)
    if (result.status !== "ready") throw new Error(result.message)
  }
  async function run<T>(action: () => Promise<T>, success: string) {
    setBusy(true)
    try {
      await action()
      toast.success(success)
      return true
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not update this auction."
      )
      return false
    } finally {
      setBusy(false)
    }
  }
  return {
    busy,
    launch: async (id: Id<"sponsorshipAuctions">, startsAt: number) => {
      await refresh(id)
      await startAuction(id)
      toast.success(
        startsAt <= Date.now() ? "Bidding is open." : "Auction scheduled."
      )
    },
    refresh: (id: Id<"sponsorshipAuctions">) =>
      run(() => refresh(id), "Competition details synced from WCA."),
    close: (id: Id<"sponsorshipAuctions">) =>
      run(() => closeAuction(id), "Auction closed."),
    remove: (id: Id<"sponsorshipAuctions">) =>
      run(() => deleteBeforeOpen(id), "Auction deleted."),
  }
}
