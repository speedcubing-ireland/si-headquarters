import { createFileRoute } from "@tanstack/react-router"
import { HelpOverview } from "@/features/help/help-overview"
import { redirectLegacyHelpHash } from "@/features/help/legacy-help-redirect"

export const Route = createFileRoute("/help/")({
  beforeLoad: redirectLegacyHelpHash,
  component: HelpOverview,
})
