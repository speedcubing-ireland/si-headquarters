import { expect, test, vi } from "vitest"
import { featureForPluginPath, pluginNavigation } from "@/plugins/registry"

vi.mock("@/config/lib/organisation", () => ({
  isFeatureEnabled: (feature: string) => feature !== "sponsors",
}))

test("disabled plugin routes stay gated even when absent from the sidebar", () => {
  expect(pluginNavigation.some((entry) => entry.feature === "sponsors")).toBe(
    false
  )
  expect(featureForPluginPath("/plugins/sponsorship")).toBe("sponsors")
  expect(featureForPluginPath("/plugins/sponsorship/auctions/new")).toBe(
    "sponsors"
  )
  expect(featureForPluginPath("/plugins/sponsorship-other")).toBeNull()
})

test("sidebar links and nested routes resolve to the same feature", () => {
  expect(pluginNavigation.map((entry) => entry.feature)).toEqual([
    "events",
    "refunds",
    "wca2fa",
    "socialMedia",
  ])
  for (const { to, feature } of pluginNavigation) {
    expect(featureForPluginPath(to)).toBe(feature)
    expect(featureForPluginPath(to + "/details")).toBe(feature)
  }
})
