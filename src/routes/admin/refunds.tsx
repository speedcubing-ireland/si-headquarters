import { createFileRoute } from "@tanstack/react-router"
import { AbilityRouteGuard } from "@/features/auth"
import { RefundsDashboard } from "@/plugins/refunds/refunds-dashboard"

export const Route = createFileRoute("/admin/refunds")({
  component: RefundsRoute,
})

function RefundsRoute() {
  return (
    <AbilityRouteGuard
      action="access"
      subject="RefundsDashboard"
      deniedMessage="Directors, Delegates, or Competitions Team access is required."
    >
      <RefundsDashboard />
    </AbilityRouteGuard>
  )
}
