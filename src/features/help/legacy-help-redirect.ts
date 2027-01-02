import { redirect, type ParsedLocation } from "@tanstack/react-router"
import { legacyHelpHashTarget } from "@/features/help/help-anchors"

/**
 * Help used to be one page, so older links point at `/help#<topic>`. This
 * sends them to the section page that now holds the topic.
 *
 * It belongs in the `/help/` route's `beforeLoad`, never in a component. While
 * a navigation away from `/help` is pending, the router already reports the new
 * location to the still-mounted page. A redirect made during render would read
 * a topic link's hash as a legacy one, restart the navigation it is part of,
 * and loop forever.
 */
export function redirectLegacyHelpHash({
  location,
}: {
  location: ParsedLocation
}): void {
  const target = legacyHelpHashTarget(location.hash)
  if (target === null) return

  throw redirect({
    to: "/help/$section",
    params: { section: target.section },
    hash: target.hash,
    replace: true,
  })
}
