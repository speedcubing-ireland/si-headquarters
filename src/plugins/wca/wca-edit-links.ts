import type { PreflightWcaArea } from "@/convex/plugins/wca/preflightReport"

const wcaEditAreas = [
  { area: "edit", label: "Competition", path: "/edit" },
  { area: "events", label: "Events", path: "/events/edit" },
  { area: "schedule", label: "Schedule", path: "/schedule/edit" },
  { area: "tabs", label: "Tabs", path: "/tabs" },
] as const

export interface WcaEditLink {
  area: Exclude<PreflightWcaArea, "none">
  label: string
  href: string
}

/**
 * Edit links for a linked WCA competition, derived from the competition URL
 * returned by the WCA. Kept in one place because the routes live outside our
 * control and should never be assembled per finding.
 */
export function wcaEditLinks(
  competitionUrl: string | null | undefined
): WcaEditLink[] {
  if (
    competitionUrl === null ||
    competitionUrl === undefined ||
    competitionUrl === ""
  ) {
    return []
  }
  let url: URL
  try {
    url = new URL(competitionUrl)
  } catch {
    return []
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return []
  const basePath = url.pathname.replace(/\/+$/, "")
  if (basePath === "") return []
  const base = `${url.origin}${basePath}`
  return wcaEditAreas.map(({ area, label, path }) => ({
    area,
    label,
    href: `${base}${path}`,
  }))
}

export function wcaEditLinkForArea(
  links: readonly WcaEditLink[],
  area: PreflightWcaArea | undefined
): WcaEditLink | undefined {
  if (area === undefined || area === "none") return undefined
  return links.find((link) => link.area === area)
}
