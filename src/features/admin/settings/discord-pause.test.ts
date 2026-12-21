import { describe, expect, it } from "vitest"
import {
  describeDiscordPause,
  discordPauseProblem,
  discordPauseState,
} from "@/features/admin/settings/discord-pause"

const pause = { startDate: "2026-12-24", endDate: "2027-01-03" }

describe("Discord pause status", () => {
  it.each([
    [null, "2026-12-24", "off"],
    [pause, "2026-12-23", "scheduled"],
    [pause, "2026-12-24", "active"],
    [pause, "2027-01-03", "active"],
    [pause, "2027-01-04", "off"],
  ] as const)("%o on %s is %s", (value, today, state) => {
    expect(discordPauseState(value, today)).toBe(state)
  })

  it("names the exact days messages stop and restart", () => {
    expect(describeDiscordPause(pause, "2026-12-21")).toBe(
      "Discord messages will stop at 00:00 on Thu 24 Dec 2026 and restart at 00:00 on Mon 4 Jan 2027 (London time)."
    )
    expect(describeDiscordPause(pause, "2026-12-30")).toBe(
      "Discord messages are paused. They restart at 00:00 on Mon 4 Jan 2027 (London time)."
    )
    expect(describeDiscordPause(pause, "2027-01-04")).toBe(
      "Discord messages are being sent as normal."
    )
  })

  it("explains dates that cannot be saved", () => {
    const today = "2026-12-21"
    expect(discordPauseProblem(pause, today)).toBeNull()
    expect(discordPauseProblem({ ...pause, endDate: "" }, today)).toMatch(
      /both/
    )
    expect(
      discordPauseProblem({ ...pause, endDate: "2026-12-23" }, today)
    ).toMatch(/before the first/)
    expect(
      discordPauseProblem(
        { startDate: "2026-12-01", endDate: "2026-12-20" },
        today
      )
    ).toMatch(/already passed/)
  })
})
