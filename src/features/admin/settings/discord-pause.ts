import { format, parse } from "date-fns"
import { organisationConfig } from "@/config/lib/organisation"
import type { DiscordPauseSettings } from "@/convex/settings/validators"

const { reminderHour, timeZoneLabel } = organisationConfig.regional

/** When catch-ups and delayed reminders go out, such as "08:00". */
export const CATCH_UP_TIME = `${String(reminderHour).padStart(2, "0")}:00`

export type DiscordPauseState = "off" | "scheduled" | "active"

/** `today` and the pause's dates are YYYY-MM-DD in the configured timezone. */
export function discordPauseState(
  pause: DiscordPauseSettings | null,
  today: string
): DiscordPauseState {
  if (pause === null || pause.endDate < today) return "off"
  return pause.startDate > today ? "scheduled" : "active"
}

function dayLabel(date: string, offsetDays = 0): string {
  const day = parse(date, "yyyy-MM-dd", new Date())
  day.setDate(day.getDate() + offsetDays)
  return format(day, "EEE d MMM yyyy")
}

/** What a pause does, or will do, with its actual dates and times. */
export function describeDiscordPause(
  pause: DiscordPauseSettings | null,
  today: string
): string {
  const state = discordPauseState(pause, today)
  if (pause === null || state === "off") {
    return "Discord messages are being sent as normal."
  }
  const restart = `at 00:00 on ${dayLabel(pause.endDate, 1)} (${timeZoneLabel} time)`
  return state === "active"
    ? `Discord messages are paused. They restart ${restart}.`
    : `Discord messages will stop at 00:00 on ${dayLabel(pause.startDate)} and restart ${restart}.`
}

/** Why these dates cannot be saved, or null if they can. */
export function discordPauseProblem(
  { startDate, endDate }: DiscordPauseSettings,
  today: string
): string | null {
  if (startDate === "" || endDate === "") {
    return "Choose both the first and the last day."
  }
  if (endDate < startDate) return "The last day cannot be before the first."
  if (endDate < today) return "The last day has already passed."
  return null
}

/** The rules shown on the settings card, in the order they matter. */
export const DISCORD_PAUSE_RULES = [
  {
    term: "During the pause",
    description:
      "HQ sends no Discord messages. Anything it would have sent is saved, including assignments, review requests, mentions, nudges and channel posts. Overdue alerts are not saved, because tasks still overdue are reported again when it ends.",
  },
  {
    term: "When it ends",
    description: `Each person and channel gets one catch-up at ${CATCH_UP_TIME} on the first day back, covering everything saved. A long one may run over several messages. Normal messages restart at 00:00 that day, and overdue alerts resume that morning.`,
  },
  {
    term: "Task reminders",
    description: `Reminders people set for themselves are sent separately, also at ${CATCH_UP_TIME} on the first day back.`,
  },
  {
    term: "Still works",
    description:
      "Buttons on Discord messages already sent, linking accounts and channels, and all emails.",
  },
  {
    term: "Ending it early",
    description: `Normal messages restart immediately. The catch-up follows within about an hour, or at ${CATCH_UP_TIME} if it is evening or night. Reminders and overdue alerts follow the next morning.`,
  },
] as const
