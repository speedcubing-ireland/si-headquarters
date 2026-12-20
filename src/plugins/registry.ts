import {
  CalendarDaysIcon,
  GavelIcon,
  MegaphoneIcon,
  ReceiptIcon,
  ShieldCheckIcon,
  type LucideIcon,
} from "lucide-react"
import type { Subject } from "@/features/auth/ability"
import { isFeatureEnabled, type FeatureId } from "@/config/lib/organisation"

const entries = [
  {
    feature: "events",
    label: "Events",
    to: "/events",
    icon: CalendarDaysIcon,
    subject: "EventsDashboard",
  },
  {
    feature: "refunds",
    label: "Refunds",
    to: "/admin/refunds",
    icon: ReceiptIcon,
    subject: "RefundsDashboard",
  },
  {
    feature: "wca2fa",
    label: "WCA 2FA",
    to: "/plugins/wca-2fa",
    icon: ShieldCheckIcon,
    subject: "Wca2fa",
  },
  {
    feature: "socialMedia",
    label: "Social Media",
    to: "/plugins/social-media",
    icon: MegaphoneIcon,
    subject: "SocialMediaDashboard",
  },
  {
    feature: "sponsors",
    label: "Sponsorship",
    to: "/plugins/sponsorship",
    icon: GavelIcon,
    subject: "SponsorPortalAdmin",
  },
] as const satisfies readonly {
  feature: FeatureId
  label: string
  to: string
  icon: LucideIcon
  subject: Subject
}[]

export const pluginNavigation = entries.filter((entry) =>
  isFeatureEnabled(entry.feature)
)

export function featureForPluginPath(pathname: string): FeatureId | null {
  return (
    entries.find(({ to }) => pathname === to || pathname.startsWith(`${to}/`))
      ?.feature ?? null
  )
}
