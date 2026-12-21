import { expect, it } from "vitest"
import { isFestiveSeason } from "@/components/festive/festive-season"

it.each([
  ["2026-11-30T23:59:59Z", false],
  ["2026-12-01T00:00:00Z", true],
  ["2026-12-25T12:00:00Z", true],
  ["2027-01-01T00:00:00Z", true],
  ["2027-01-06T23:59:59Z", true],
  ["2027-01-07T00:00:00Z", false],
  ["2027-07-01T12:00:00Z", false],
])("%s in season: %s", (now, expected) => {
  expect(isFestiveSeason(new Date(now))).toBe(expected)
})
