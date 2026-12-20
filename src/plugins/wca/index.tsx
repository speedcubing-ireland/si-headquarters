import { GlobeIcon } from "lucide-react"
import type { IntegrationPlugin } from "@/plugins/integrations/registry"
import { AchievementsBadgesCard } from "@/plugins/wca/achievements-badges-card"
import { PreflightCard } from "@/plugins/wca/preflight-card"
import { LinkWcaCompetitionButton } from "@/plugins/wca/link-wca-competition-button"

export const wcaIntegrationPlugin = {
  id: "wca",
  linkedResource: {
    resourceType: "wcaCompetition",
    objectTypes: ["competitions"],
  },
  adminIcon: GlobeIcon,
  matchesResourceType: (type) => type === "wcaCompetition",
  resourceIcon: () => <GlobeIcon className="text-blue-600" />,
  resourceLabel: (data) =>
    data.resourceType === "wcaCompetition" ? data.name : "WCA",
  resourceHref: (data) =>
    data.resourceType === "wcaCompetition" ? data.url : undefined,
  LinkResourceAction: LinkWcaCompetitionButton,
  taskIntegrationIds: ["wca.achievements-badges", "wca.preflight"],
  taskIntegrationCards: {
    "wca.achievements-badges": AchievementsBadgesCard,
    "wca.preflight": PreflightCard,
  },
} satisfies IntegrationPlugin
