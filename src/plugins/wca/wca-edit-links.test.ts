import { expect, test } from "vitest"
import { wcaEditLinkForArea, wcaEditLinks } from "@/plugins/wca/wca-edit-links"

test("builds WCA edit links from a linked competition URL", () => {
  const links = wcaEditLinks(
    "https://www.worldcubeassociation.org/competitions/CastletownShowdown2027"
  )
  expect(links).toEqual([
    {
      area: "edit",
      label: "Competition",
      href: "https://www.worldcubeassociation.org/competitions/CastletownShowdown2027/edit",
    },
    {
      area: "events",
      label: "Events",
      href: "https://www.worldcubeassociation.org/competitions/CastletownShowdown2027/events/edit",
    },
    {
      area: "schedule",
      label: "Schedule",
      href: "https://www.worldcubeassociation.org/competitions/CastletownShowdown2027/schedule/edit",
    },
    {
      area: "tabs",
      label: "Tabs",
      href: "https://www.worldcubeassociation.org/competitions/CastletownShowdown2027/tabs",
    },
  ])
  expect(wcaEditLinkForArea(links, "events")?.href).toBe(
    "https://www.worldcubeassociation.org/competitions/CastletownShowdown2027/events/edit"
  )
  expect(wcaEditLinkForArea(links, "none")).toBeUndefined()
  expect(wcaEditLinkForArea(links, undefined)).toBeUndefined()
})

test("normalises trailing slashes and keeps the competition's origin", () => {
  expect(
    wcaEditLinks(
      "https://staging.worldcubeassociation.org/competitions/Test2027/"
    )[0]?.href
  ).toBe("https://staging.worldcubeassociation.org/competitions/Test2027/edit")
})

test.each([null, undefined, "", "not a url", "javascript:alert(1)", "/"])(
  "returns no edit links for an unsafe or missing URL: %s",
  (url) => {
    expect(wcaEditLinks(url)).toEqual([])
  }
)
