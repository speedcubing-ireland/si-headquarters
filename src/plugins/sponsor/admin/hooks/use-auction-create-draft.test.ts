import { describe, expect, it } from "vitest"
import {
  computeAuctionScheduleMs,
  computeEndFromStartMs,
  shiftAuctionStart,
} from "./use-auction-create-draft"

const HOUR_MS = 60 * 60 * 1000
const NOW = Date.UTC(2026, 0, 1, 12, 0, 0)

describe("shiftAuctionStart", () => {
  const draft = {
    startsAtInput: "2027-01-21T18:00",
    endsAtInput: "2027-01-21T20:45",
  }
  it("keeps a custom bidding duration when the new window crosses midnight", () => {
    expect(shiftAuctionStart(draft, "2027-01-24T23:30")).toEqual({
      startsAtInput: "2027-01-24T23:30",
      endsAtInput: "2027-01-25T02:15",
    })
  })

  it("leaves the closing time alone while a time is incomplete or invalid", () => {
    const startsAtInput = "2027-01-24T"
    expect(shiftAuctionStart(draft, startsAtInput)).toEqual({ startsAtInput })
    expect(
      shiftAuctionStart(
        { ...draft, endsAtInput: draft.startsAtInput },
        draft.startsAtInput
      )
    ).toEqual({ startsAtInput: draft.startsAtInput })
  })
})

describe("computeEndFromStartMs", () => {
  it("adds the duration in hours to the start time", () => {
    expect(computeEndFromStartMs(NOW, 2)).toBe(NOW + 2 * HOUR_MS)
  })

  it("scales linearly with duration", () => {
    expect(computeEndFromStartMs(NOW, 5) - NOW).toBe(5 * HOUR_MS)
  })

  it("is independent of when now is — only start matters", () => {
    const start = NOW + 3 * HOUR_MS
    expect(computeEndFromStartMs(start, 1)).toBe(start + HOUR_MS)
  })
})

describe("computeAuctionScheduleMs", () => {
  it("starts the auction after the configured delay", () => {
    const { startsAt } = computeAuctionScheduleMs(NOW, {
      startDelayHours: 1,
      durationHours: 1,
    })
    expect(startsAt).toBe(NOW + HOUR_MS)
  })

  it("ends the auction the configured duration after the start, not after now", () => {
    const { startsAt, endsAt } = computeAuctionScheduleMs(NOW, {
      startDelayHours: 2,
      durationHours: 3,
    })
    expect(startsAt).toBe(NOW + 2 * HOUR_MS)
    expect(endsAt).toBe(startsAt + 3 * HOUR_MS)
    expect(endsAt).toBe(NOW + 5 * HOUR_MS)
  })

  it("scales linearly with the delay", () => {
    const { startsAt: starts3h } = computeAuctionScheduleMs(NOW, {
      startDelayHours: 3,
      durationHours: 1,
    })
    expect(starts3h - NOW).toBe(3 * HOUR_MS)
  })

  it("scales linearly with the duration", () => {
    const { startsAt, endsAt } = computeAuctionScheduleMs(NOW, {
      startDelayHours: 1,
      durationHours: 4,
    })
    expect(endsAt - startsAt).toBe(4 * HOUR_MS)
  })

  it("duration gap is independent of start delay", () => {
    const a = computeAuctionScheduleMs(NOW, {
      startDelayHours: 1,
      durationHours: 2,
    })
    const b = computeAuctionScheduleMs(NOW, {
      startDelayHours: 5,
      durationHours: 2,
    })
    expect(a.endsAt - a.startsAt).toBe(b.endsAt - b.startsAt)
  })
})
