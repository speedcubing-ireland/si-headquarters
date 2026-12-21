import { formatInTimeZone } from "date-fns-tz"
import { organisationConfig } from "@/config/lib/organisation"

/** 1 December to 6 January, in the organisation's timezone. */
export function isFestiveSeason(now: Date = new Date()): boolean {
  const day = formatInTimeZone(
    now,
    organisationConfig.regional.timeZone,
    "MM-dd"
  )
  return day >= "12-01" || day <= "01-06"
}
