import { formatInTimeZone } from "date-fns-tz"
import { z } from "zod"
import type { PreflightData } from "@/convex/plugins/wca/preflightData"
import type { PreflightFinding } from "@/convex/plugins/wca/preflightReport"

interface OfficialEventSpec {
  name: string
  validFormats: readonly string[]
  cutoffAttempts?: Record<string, readonly number[]>
  allowCumulative: boolean
  uses3x3Cube?: boolean
}

// Official WCA events per Regulation 9b (as of April 2026).
export const OFFICIAL_EVENTS: Record<string, OfficialEventSpec> = {
  "333": {
    name: "3x3x3 Cube",
    validFormats: ["a"],
    cutoffAttempts: { a: [2] },
    allowCumulative: true,
    uses3x3Cube: true,
  },
  "222": {
    name: "2x2x2 Cube",
    validFormats: ["a"],
    cutoffAttempts: { a: [2] },
    allowCumulative: true,
  },
  "444": {
    name: "4x4x4 Cube",
    validFormats: ["a"],
    cutoffAttempts: { a: [2] },
    allowCumulative: true,
  },
  "555": {
    name: "5x5x5 Cube",
    validFormats: ["a"],
    cutoffAttempts: { a: [2] },
    allowCumulative: true,
  },
  "666": {
    name: "6x6x6 Cube",
    validFormats: ["m"],
    cutoffAttempts: { m: [1] },
    allowCumulative: true,
  },
  "777": {
    name: "7x7x7 Cube",
    validFormats: ["m"],
    cutoffAttempts: { m: [1] },
    allowCumulative: true,
  },
  "333bf": {
    name: "3x3x3 Blindfolded",
    validFormats: ["5"],
    allowCumulative: true,
    uses3x3Cube: true,
  },
  "333fm": {
    name: "3x3x3 Fewest Moves",
    validFormats: ["1", "2", "m"],
    cutoffAttempts: { "2": [1], m: [1, 2] },
    allowCumulative: false,
    uses3x3Cube: true,
  },
  "333oh": {
    name: "3x3x3 One-Handed",
    validFormats: ["a"],
    cutoffAttempts: { a: [2] },
    allowCumulative: true,
    uses3x3Cube: true,
  },
  clock: {
    name: "Clock",
    validFormats: ["a"],
    cutoffAttempts: { a: [2] },
    allowCumulative: true,
  },
  minx: {
    name: "Megaminx",
    validFormats: ["a"],
    cutoffAttempts: { a: [2] },
    allowCumulative: true,
  },
  pyram: {
    name: "Pyraminx",
    validFormats: ["a"],
    cutoffAttempts: { a: [2] },
    allowCumulative: true,
  },
  skewb: {
    name: "Skewb",
    validFormats: ["a"],
    cutoffAttempts: { a: [2] },
    allowCumulative: true,
  },
  sq1: {
    name: "Square-1",
    validFormats: ["a"],
    cutoffAttempts: { a: [2] },
    allowCumulative: true,
  },
  "444bf": {
    name: "4x4x4 Blindfolded",
    validFormats: ["3"],
    allowCumulative: true,
  },
  "555bf": {
    name: "5x5x5 Blindfolded",
    validFormats: ["3"],
    allowCumulative: true,
  },
  "333mbf": {
    name: "3x3x3 Multi-Blind",
    validFormats: ["1", "2", "3"],
    cutoffAttempts: { "2": [1], "3": [1, 2] },
    allowCumulative: false,
    uses3x3Cube: true,
  },
}

const FORMAT_LABELS: Record<string, string> = {
  "1": "Best of 1",
  "2": "Best of 2",
  "3": "Best of 3",
  "5": "Best of 5",
  a: "Average of 5",
  m: "Mean of 3",
}

const LOWERCASE_WORDS = new Set([
  "a",
  "an",
  "and",
  "at",
  "by",
  "for",
  "in",
  "of",
  "on",
  "the",
  "to",
  "with",
])

const MS_PER_HOUR = 3_600_000
const MS_PER_DAY = 86_400_000
const PIN_WARNING_METERS = 15
const PIN_ERROR_METERS = 100

// "clock" is intentionally omitted to avoid false positives on "o'clock".
const STALE_EVENT_PATTERNS: readonly { eventId: string; pattern: RegExp }[] = [
  { eventId: "sq1", pattern: /\bsquare[- ]1\b|\bsq[- ]?1\b/i },
  { eventId: "333mbf", pattern: /\bmulti[- ]?blind\b|\bmbld\b/i },
  { eventId: "333fm", pattern: /\bfewest moves\b|\bfmc\b/i },
  { eventId: "333oh", pattern: /\bone[- ]handed\b/i },
  { eventId: "333bf", pattern: /\b3bld\b|\b3x3x3 blindfolded\b/i },
  { eventId: "444bf", pattern: /\b4bld\b|\b4x4x4 blindfolded\b/i },
  { eventId: "555bf", pattern: /\b5bld\b|\b5x5x5 blindfolded\b/i },
  { eventId: "minx", pattern: /\bmegaminx\b/i },
  { eventId: "pyram", pattern: /\bpyraminx\b/i },
  { eventId: "skewb", pattern: /\bskewb\b/i },
  { eventId: "666", pattern: /\b6x6x6\b/i },
  { eventId: "777", pattern: /\b7x7x7\b/i },
]

const WCA_LIVE_URL = /https?:\/\/live\.worldcubeassociation\.org[^\s)"'<>]*/gi
const DISCORD_INVITE_URL =
  /https?:\/\/(?:discord\.gg|discord(?:app)?\.com\/invite)\/[^\s)"'<>]*/gi
const COMPETITION_GROUPS_URL =
  /https?:\/\/(?:www\.)?competitiongroups\.com[^\s)"'<>]*/gi
const GENERIC_URL = /https?:\/\/[^\s)"'<>]+/gi

const competitionFieldsSchema = z.object({
  start_date: z.string().optional(),
  end_date: z.string().optional(),
  short_name: z.string().optional(),
  city: z.string().optional(),
  venue: z.string().optional(),
  venue_address: z.string().optional(),
  main_event_id: z.string().nullish(),
  announced_at: z.string().nullish(),
  registration_open: z.string().optional(),
  registration_close: z.string().optional(),
  use_wca_registration: z.boolean().optional(),
  "using_payment_integrations?": z.boolean().optional(),
  base_entry_fee_lowest_denomination: z.number().optional(),
  currency_code: z.string().optional(),
  refund_policy_limit_date: z.string().optional(),
  waiting_list_deadline_date: z.string().optional(),
  event_change_deadline_date: z.string().optional(),
  guests_enabled: z.boolean().optional(),
  guest_entry_status: z.string().optional(),
  guests_per_registration_limit: z.number().nullish(),
  scoretaking_software: z.string().optional(),
  latitude_degrees: z.number().optional(),
  longitude_degrees: z.number().optional(),
  information: z.string().optional(),
})

const participationSourceSchema = z.object({
  type: z.enum(["registrations", "round", "linkedRounds"]),
  resultCondition: z.looseObject({}).nullish(),
})

interface FlatActivity {
  venueName: string
  roomName: string
  name: string
  activityCode: string
  startMs: number
  endMs: number
  durationMinutes: number
  isChild: boolean
}

interface LinkHit {
  location: string
  url: string
}

interface UnofferedEventMention {
  eventId: string
  eventName: string
  location: string
  snippet: string
}

interface ScheduledSlotFact {
  venue: string
  room: string
  startUtc: string
  endUtc: string
  startLocal: string
  endLocal: string
  durationMinutes: number
}

interface RoundFact {
  id: string
  format: string
  formatLabel: string
  timeLimit: {
    formatted: string
    centiseconds: number
    cumulative: boolean
    cumulativeRoundIds: string[]
  } | null
  cutoff: {
    numberOfAttempts: number
    formatted: string
    resultValue: number
  } | null
  linkedRounds?: string[]
  participationSource: PreflightData["events"][number]["rounds"][number]["participationRuleset"]["participationSource"]
  scheduledSlots: ScheduledSlotFact[]
}

interface EventFact {
  id: string
  name: string
  official: boolean
  isMainEvent: boolean
  rounds: RoundFact[]
}

interface DaySpanFact {
  day: string
  firstStartLocal: string
  lastEndLocal: string
  spanHours: number
}

interface MbldFact {
  round: string
  startLocal: string
  submissionSlots: { name: string; startLocal: string; endLocal: string }[]
  overlapping3x3Events: string[]
  between3x3Events: string[]
}

export interface PreflightFacts {
  reviewedAtUtc: string
  reviewedAtLocal: string
  primaryTimeZone: string
  timing: {
    startDate: string | null
    endDate: string | null
    announcedAtUtc: string | null
    daysToStartFromReviewOrAnnouncement: number | null
    minAnnouncementDaysRequired: number
    registrationOpenUtc: string | null
    registrationOpenLocal: string | null
    registrationCloseUtc: string | null
    registrationCloseLocal: string | null
    hoursToRegistrationOpen: number | null
    registrationOpenAtZeroSeconds: boolean | null
    submittedFridayOrWeekendUtc: boolean | null
    waitingListDeadlineUtc: string | null
    refundDeadlineUtc: string | null
    eventChangeDeadlineUtc: string | null
  }
  naming: {
    id: string
    name: string
    nameLength: number
    shortName: string | null
    shortNameLength: number | null
    expectedIdFromShortName: string | null
    city: string | null
    startYear: string | null
  }
  pins: {
    main: { lat: number; lng: number } | null
    scheduleVenues: {
      name: string
      lat: number | null
      lng: number | null
      distanceFromMainMeters: number | null
    }[]
  }
  scoretaking: { raw: string | null; label: string }
  events: EventFact[]
  scheduleDaySpans: DaySpanFact[]
  mbld: MbldFact[]
  extractedLinks: {
    wcaLiveLinks: LinkHit[]
    discordLinks: LinkHit[]
    groupsLinks: LinkHit[]
    totalUrls: number
  }
  unofferedEventMentions: UnofferedEventMention[]
  notExposedInWcaApi: string[]
}

export interface PreflightChecksResult {
  findings: PreflightFinding[]
  passedChecks: string[]
  facts: PreflightFacts
}

function hasText(value: string | null | undefined): value is string {
  return value !== null && value !== undefined && value !== ""
}

function formatCentiseconds(cs: number): string {
  const totalSeconds = Math.floor(cs / 100)
  const remainderCs = Math.round(cs % 100)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const secPart = `${String(seconds).padStart(2, "0")}${
    remainderCs > 0 ? `.${String(remainderCs).padStart(2, "0")}` : ""
  }`
  if (hours > 0) {
    return `${String(hours)}:${String(minutes).padStart(2, "0")}:${secPart}`
  }
  return `${String(minutes)}:${secPart}`
}

function formatLocal(isoOrMs: string | number, timeZone: string): string {
  try {
    const date = new Date(isoOrMs)
    if (Number.isNaN(date.getTime())) return String(isoOrMs)
    return formatInTimeZone(date, timeZone, "yyyy-MM-dd HH:mm zzz")
  } catch {
    return new Date(isoOrMs).toISOString()
  }
}

function formatReadableDateOnly(dateStr: string): string {
  const ms = parseUtcMidnight(dateStr)
  if (ms === null) return dateStr
  return formatInTimeZone(new Date(ms), "UTC", "EEE d MMM yyyy")
}

function formatReadableTime(
  isoOrMs: string | number,
  timeZone: string
): string {
  try {
    const date = new Date(isoOrMs)
    if (Number.isNaN(date.getTime())) return String(isoOrMs)
    return formatInTimeZone(date, timeZone, "HH:mm zzz")
  } catch {
    return formatUtc(isoOrMs)
  }
}

function formatReadableDate(
  isoOrMs: string | number,
  timeZone: string
): string {
  try {
    const date = new Date(isoOrMs)
    if (Number.isNaN(date.getTime())) return String(isoOrMs)
    return formatInTimeZone(date, timeZone, "d MMM yyyy, HH:mm zzz")
  } catch {
    return formatUtc(isoOrMs)
  }
}

function formatUtc(isoOrMs: string | number): string {
  const date = new Date(isoOrMs)
  if (Number.isNaN(date.getTime())) return String(isoOrMs)
  return date.toISOString().replace(".000Z", "Z")
}

function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const rad = Math.PI / 180
  const dLat = (lat2 - lat1) * rad
  const dLon = (lon2 - lon1) * rad
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return Math.round(6_371_000 * c)
}

function roundNumberFromId(roundId: string): number {
  const match = /-r(\d+)$/.exec(roundId)
  return match ? Number(match[1]) : 1
}

function snippetAround(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 40)
  const end = Math.min(text.length, index + length + 50)
  const raw = text.slice(start, end).replace(/\s+/g, " ").trim()
  return `${start > 0 ? "…" : ""}${raw}${end < text.length ? "…" : ""}`
}

function parseUtcMidnight(dateStr: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null
  const ms = Date.parse(`${dateStr}T00:00:00Z`)
  return Number.isNaN(ms) ? null : ms
}

function roundToOneDecimal(value: number): number {
  return Math.round(value * 10) / 10
}

function hasWhitespaceIssue(value: string): string | null {
  if (value !== value.trim()) return "leading or trailing whitespace"
  if (/ {2,}/.test(value)) return "repeated spaces"
  return null
}

function findCapitalizationIssues(name: string): string[] {
  const tokens = name.split(/(\s+|:\s*|-\s+)/)
  const issues: string[] = []
  let seenFirstWord = false
  let afterMajorBreak = false
  for (const token of tokens) {
    if (token.trim() === "") continue
    if (token.startsWith(":")) {
      afterMajorBreak = true
      continue
    }
    if (token.startsWith("-")) continue
    const clean = token.replace(/^['"(]+|['"),.!?]+$/g, "")
    const lower = clean.toLowerCase()
    if (
      seenFirstWord &&
      !afterMajorBreak &&
      LOWERCASE_WORDS.has(lower) &&
      clean !== lower &&
      clean.length > 0 &&
      clean.startsWith(clean[0].toUpperCase()) &&
      (clean.length === 1 || clean !== clean.toUpperCase())
    ) {
      issues.push(`"${clean}" → "${lower}"`)
    }
    seenFirstWord = true
    afterMajorBreak = false
  }
  return issues
}

function flattenActivities(
  schedule: PreflightData["schedule"]
): FlatActivity[] {
  const out: FlatActivity[] = []
  const visit = (
    venueName: string,
    roomName: string,
    item: PreflightData["schedule"]["venues"][number]["rooms"][number]["activities"][number],
    isChild: boolean
  ) => {
    const startMs = Date.parse(item.startTime)
    const endMs = Date.parse(item.endTime)
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs)) {
      out.push({
        venueName,
        roomName,
        name: item.name,
        activityCode: item.activityCode,
        startMs,
        endMs,
        durationMinutes: Math.round((endMs - startMs) / 60_000),
        isChild,
      })
    }
    for (const child of item.childActivities) {
      visit(venueName, roomName, child, true)
    }
  }
  for (const venue of schedule.venues) {
    for (const room of venue.rooms) {
      for (const act of room.activities) {
        visit(venue.name, room.name, act, false)
      }
    }
  }
  return out
}

function isSubmissionActivity(act: FlatActivity): boolean {
  const code = act.activityCode.toLowerCase()
  const name = act.name.toLowerCase()
  if (code.startsWith("333mbf")) return false
  return (
    /(submi|drop[- ]?off|hand[- ]?in|cube check|puzzle check)/.test(name) ||
    (code.startsWith("other-misc") && /mbf|multi|blind/.test(name))
  )
}

function isOverlap(a: FlatActivity, b: FlatActivity): boolean {
  return a.startMs < b.endMs && b.startMs < a.endMs
}

function eventIdFromActivityCode(code: string): string | null {
  if (code.startsWith("other-")) return null
  const match = /^([a-z0-9]+)-r\d+(?:-|$)/.exec(code)
  return match ? match[1] : null
}

function baseRoundIdFromActivityCode(code: string): string | null {
  if (code.startsWith("other-")) return null
  const match = /^([a-z0-9]+-r\d+)(?:-|$)/.exec(code)
  return match ? match[1] : null
}

function autoFinding(
  finding: Omit<PreflightFinding, "source">
): PreflightFinding {
  return { ...finding, source: "auto" }
}

function formatEventLabel(eventId: string): string {
  return getOfficialSpec(eventId)?.name ?? eventId
}

function formatRoundLabel(roundId: string): string {
  const base = baseRoundIdFromActivityCode(roundId) ?? roundId
  const match = /^([a-z0-9]+)-r(\d+)$/.exec(base)
  if (match === null) return base
  return `${formatEventLabel(match[1])} Round ${match[2]}`
}

function getOfficialSpec(eventId: string): OfficialEventSpec | undefined {
  return Object.hasOwn(OFFICIAL_EVENTS, eventId)
    ? OFFICIAL_EVENTS[eventId]
    : undefined
}

export function runDeterministicPreflightChecks(
  data: PreflightData,
  reviewedAtMs: number
): PreflightChecksResult {
  const parsedFields = competitionFieldsSchema.safeParse(data.competition)
  const fields = parsedFields.success ? parsedFields.data : {}
  const findings: PreflightFinding[] = []
  const passedChecks: string[] = []

  const startDate = fields.start_date
  const endDate = fields.end_date
  const startYear = hasText(startDate) ? startDate.slice(0, 4) : undefined
  const shortName = fields.short_name
  const city = fields.city
  const venueField = fields.venue
  const venueAddress = fields.venue_address
  const mainEventId = fields.main_event_id
  const announcedAt = hasText(fields.announced_at) ? fields.announced_at : null
  const regOpen = fields.registration_open
  const regClose = fields.registration_close
  const useWcaReg = fields.use_wca_registration
  const usingPaymentIntegrations = fields["using_payment_integrations?"]
  const baseEntryFee = fields.base_entry_fee_lowest_denomination
  const currencyCode = fields.currency_code
  const refundDeadline = fields.refund_policy_limit_date
  const waitingListDeadline = fields.waiting_list_deadline_date
  const eventChangeDeadline = fields.event_change_deadline_date
  const guestsEnabled = fields.guests_enabled
  const guestEntryStatus = fields.guest_entry_status
  const guestsLimit = fields.guests_per_registration_limit
  const scoretakingSoftware = fields.scoretaking_software
  const mainLat = fields.latitude_degrees
  const mainLng = fields.longitude_degrees
  const information = fields.information ?? ""

  const firstVenueTz = data.schedule.venues[0]?.timezone
  const primaryTimeZone = hasText(firstVenueTz) ? firstVenueTz : "UTC"

  let namingClean = true
  let venueClean = true
  let eventsClean = true
  let scheduleClean = true
  let datesClean = true
  let tabsClean = true

  // 1. Naming, Short Name, ID & Whitespace
  const { name, id } = data.competition
  if (name.length > 50) {
    namingClean = false
    findings.push(
      autoFinding({
        severity: "error",
        category: "naming",
        wcaArea: "edit",
        title: "Competition name exceeds 50 characters",
        location: "Name field",
        evidence: `"${name}" is ${String(name.length)} characters long (limit is 50 including spaces).`,
        reference: "Announcement Criteria 1.5",
        recommendation:
          "Shorten the competition name to 50 characters or fewer including spaces.",
      })
    )
  }
  if (shortName !== undefined && shortName.length > 32) {
    namingClean = false
    findings.push(
      autoFinding({
        severity: "error",
        category: "naming",
        wcaArea: "edit",
        title: "Short name exceeds 32 characters",
        location: "Short name field",
        evidence: `"${shortName}" is ${String(shortName.length)} characters long (limit is 32).`,
        reference: "Announcement Criteria 1.13.1",
        recommendation: "Shorten the short name to 32 characters or fewer.",
      })
    )
  }
  if (shortName !== undefined) {
    const expectedId = shortName.replaceAll(" ", "")
    if (expectedId !== id) {
      namingClean = false
      findings.push(
        autoFinding({
          severity: "warning",
          category: "naming",
          wcaArea: "edit",
          title: "Competition ID does not match short name",
          location: "ID and Short name fields",
          evidence: `ID is "${id}", while removing spaces from short name "${shortName}" gives "${expectedId}".`,
          reference: "Announcement Criteria 1.13.2",
          recommendation: `Align the ID with "${expectedId}" or confirm a series/historical consistency exception applies.`,
        })
      )
    }
  }
  if (startYear !== undefined) {
    const missingYearFields: string[] = []
    if (!name.trim().endsWith(startYear)) {
      missingYearFields.push(`name ("${name}")`)
    }
    if (shortName !== undefined && !shortName.trim().endsWith(startYear)) {
      missingYearFields.push(`short name ("${shortName}")`)
    }
    if (!id.endsWith(startYear)) missingYearFields.push(`ID ("${id}")`)
    if (missingYearFields.length > 0) {
      namingClean = false
      findings.push(
        autoFinding({
          severity: "error",
          category: "naming",
          wcaArea: "edit",
          title: `Naming field missing year ${startYear}`,
          location: "Name, Short name, or ID",
          evidence: `Does not end with start year ${startYear}: ${missingYearFields.join(", ")}.`,
          reference: "Announcement Criteria 1.3",
          recommendation: `Update the affected field(s) to end with ${startYear}.`,
        })
      )
    }
  }
  const disallowedChars = [...new Set(name.match(/[^A-Za-z0-9 '.:&-]/g) ?? [])]
  if (disallowedChars.length > 0) {
    namingClean = false
    findings.push(
      autoFinding({
        severity: "error",
        category: "naming",
        wcaArea: "edit",
        title: "Disallowed character(s) in competition name",
        location: "Name field",
        evidence: `"${name}" contains disallowed character(s): ${disallowedChars.map((c) => `"${c}"`).join(", ")}.`,
        reference: "Announcement Criteria 1.4.1",
        recommendation:
          "Use only letters, digits, spaces, and permitted punctuation (apostrophe, period, colon, hyphen, ampersand).",
      })
    )
  }
  const capIssues = findCapitalizationIssues(name)
  if (capIssues.length > 0) {
    namingClean = false
    findings.push(
      autoFinding({
        severity: "warning",
        category: "naming",
        wcaArea: "edit",
        title: "Capitalized article or preposition in name",
        location: "Name field",
        evidence: `"${name}" capitalizes: ${capIssues.join(", ")}.`,
        reference: "Announcement Criteria 1.1.2",
        recommendation:
          "Lowercase articles and prepositions in the name (and matching short name/ID) unless part of a venue/company stylization.",
      })
    )
  }
  if (/\bchampionships\b/i.test(name)) {
    namingClean = false
    findings.push(
      autoFinding({
        severity: "error",
        category: "naming",
        wcaArea: "edit",
        title: '"Championship" must be singular in name',
        location: "Name field",
        evidence: `"${name}" uses the plural "Championships".`,
        reference: "Announcement Criteria 9.2.2",
        recommendation: 'Change "Championships" to singular "Championship".',
      })
    )
  }
  if (/\b(competition|comp)\b/i.test(name)) {
    namingClean = false
    findings.push(
      autoFinding({
        severity: "warning",
        category: "naming",
        wcaArea: "edit",
        title: "Name may contain unnecessary word",
        location: "Name field",
        evidence: `"${name}" contains "Competition" or "Comp".`,
        reference: "Announcement Criteria 1.12",
        recommendation:
          'Remove unnecessary words like "Competition" or "Comp" unless essential to the name.',
      })
    )
  }
  const whitespaceFields: [string, string | undefined][] = [
    ["Name", name],
    ["Short name", shortName],
    ["City", city],
    ["Venue", venueField],
    ["Venue address", venueAddress],
  ]
  for (const [label, value] of whitespaceFields) {
    if (value === undefined) continue
    const issue = hasWhitespaceIssue(value)
    if (issue !== null) {
      namingClean = false
      findings.push(
        autoFinding({
          severity: "warning",
          category: "naming",
          wcaArea: "edit",
          title: `Extra whitespace in ${label.toLowerCase()} field`,
          location: `${label} field`,
          evidence: `"${value}" has ${issue}.`,
          reference: "Past WCAT feedback (formatting hygiene)",
          recommendation: `Trim and collapse extra spaces in the ${label.toLowerCase()} field.`,
        })
      )
    }
  }
  if (namingClean) passedChecks.push("Name, short name, ID & whitespace")

  // 2. Venue & Location Pin Consistency
  const pinDistances: { venue: string; distanceMeters: number | null }[] = []
  if (data.schedule.venues.length === 0) {
    venueClean = false
    findings.push(
      autoFinding({
        severity: "error",
        category: "venue",
        wcaArea: "schedule",
        title: "No venue configured on the schedule tab",
        location: "Schedule tab",
        evidence: "No venues have been added to the schedule yet.",
        reference: "Announcement Criteria 2.1, 8.1",
        recommendation:
          "Add the competition venue and coordinates in the WCA schedule editor.",
      })
    )
  } else {
    for (const v of data.schedule.venues) {
      if (v.latitudeMicrodegrees === null || v.longitudeMicrodegrees === null) {
        venueClean = false
        pinDistances.push({ venue: v.name, distanceMeters: null })
        findings.push(
          autoFinding({
            severity: "error",
            category: "venue",
            wcaArea: "schedule",
            title: "Schedule venue is missing coordinates",
            location: `Schedule venue "${v.name}"`,
            evidence: `Venue "${v.name}" has no latitude/longitude pin set on the schedule tab.`,
            reference: "Announcement Criteria 2.1, 8.1",
            recommendation:
              "Set the venue pin on the schedule tab to match the competition venue coordinates.",
          })
        )
        continue
      }
      if (mainLat === undefined || mainLng === undefined) {
        pinDistances.push({ venue: v.name, distanceMeters: null })
        continue
      }
      const schedLat = v.latitudeMicrodegrees / 1_000_000
      const schedLng = v.longitudeMicrodegrees / 1_000_000
      const distanceMeters = haversineMeters(
        mainLat,
        mainLng,
        schedLat,
        schedLng
      )
      pinDistances.push({ venue: v.name, distanceMeters })
      if (
        data.schedule.venues.length === 1 &&
        distanceMeters >= PIN_WARNING_METERS
      ) {
        venueClean = false
        const severity =
          distanceMeters >= PIN_ERROR_METERS ? "error" : "warning"
        findings.push(
          autoFinding({
            severity,
            category: "venue",
            wcaArea: "schedule",
            title: `Venue pins differ by ${String(distanceMeters)} m`,
            location: `Main page vs schedule venue "${v.name}"`,
            evidence: `Main pin (${mainLat.toFixed(6)}, ${mainLng.toFixed(6)}) is ${String(distanceMeters)} m away from schedule pin (${schedLat.toFixed(6)}, ${schedLng.toFixed(6)}).`,
            reference: "Announcement Criteria 2.1 & past WCAT checks",
            recommendation:
              "Align the main page and schedule venue pins to the same coordinates (or note if a neutral pin is intentional).",
          })
        )
      }
    }
  }
  if (venueClean && data.schedule.venues.length > 0) {
    const firstDist = pinDistances[0]?.distanceMeters
    passedChecks.push(
      firstDist !== null
        ? `Venue pin matches schedule (${String(firstDist)} m)`
        : "Schedule venue configured"
    )
  }

  // 3. Official Events, Formats, Cutoffs, Time Limits & Main Event
  if (data.events.length === 0) {
    eventsClean = false
    findings.push(
      autoFinding({
        severity: "error",
        category: "events",
        wcaArea: "events",
        title: "No events configured",
        location: "Events tab",
        evidence: "The competition lists zero events.",
        reference: "WCA Competition Requirements 6",
        recommendation: "Add at least one official WCA event.",
      })
    )
  }

  if (mainEventId === null) {
    eventsClean = false
    findings.push(
      autoFinding({
        severity: "warning",
        category: "events",
        wcaArea: "edit",
        title: "No main event selected",
        location: "Competition settings (Main event)",
        evidence:
          "Competitions usually designate a main event (typically 3x3x3 Cube).",
        reference: "Announcement Criteria 7.3",
        recommendation:
          "Choose a main event on the competition settings page, or leave it blank for Quiet/FMC Championships.",
      })
    )
  } else if (mainEventId !== undefined) {
    if (!data.competition.event_ids.includes(mainEventId)) {
      eventsClean = false
      findings.push(
        autoFinding({
          severity: "error",
          category: "events",
          wcaArea: "edit",
          title: `Main event "${formatEventLabel(mainEventId)}" isn't offered`,
          location: "Competition settings (Main event)",
          evidence:
            "The selected main event isn't included in this competition's event list.",
          reference: "Announcement Criteria 7.3.4",
          recommendation:
            "Pick an official event offered at this competition on the competition settings page.",
        })
      )
    } else if (mainEventId !== "333") {
      eventsClean = false
      const label = formatEventLabel(mainEventId)
      findings.push(
        autoFinding({
          severity: "warning",
          category: "events",
          wcaArea: "edit",
          title: `Non-standard main event (${label})`,
          location: "Competition settings (Main event)",
          evidence: `Most competitions use 3x3x3 Cube as the main event instead of ${label}.`,
          reference: "Announcement Criteria 7.3.2 & 9.1.6",
          recommendation:
            "Confirm this choice is intentional and explain it on the competition page (championships must use 3x3x3 Cube, or none for Quiet/FMC).",
        })
      )
    }
  }

  const allRounds = new Map<
    string,
    {
      eventId: string
      roundNumber: number
      totalRounds: number
      round: PreflightData["events"][number]["rounds"][number]
    }
  >()
  const eventSummaries: EventFact[] = []
  const activities = flattenActivities(data.schedule)
  const topLevelActivities = activities.filter((a) => !a.isChild)

  for (const event of data.events) {
    const spec = getOfficialSpec(event.id)
    if (spec === undefined) {
      eventsClean = false
      findings.push(
        autoFinding({
          severity: "error",
          category: "events",
          wcaArea: "events",
          title: `"${event.id}" is not an official WCA event`,
          location: `Events tab (event "${event.id}")`,
          evidence: `Event ID "${event.id}" is not listed in WCA Regulation 9b.`,
          reference: "WCA Regulation 9b",
          recommendation: `Remove "${event.id}" from the Events page (unofficial events cannot be listed as official events).`,
        })
      )
    }
    const roundSummaries: RoundFact[] = []
    const roundsById = new Map(event.rounds.map((r) => [r.id, r]))

    for (const r of event.rounds) {
      const roundNum = roundNumberFromId(r.id)
      allRounds.set(r.id, {
        eventId: event.id,
        roundNumber: roundNum,
        totalRounds: event.rounds.length,
        round: r,
      })

      const roundName = formatRoundLabel(r.id)
      const formatLabel = Object.hasOwn(FORMAT_LABELS, r.format)
        ? FORMAT_LABELS[r.format]
        : `Unknown (${r.format})`
      if (spec !== undefined && !spec.validFormats.includes(r.format)) {
        eventsClean = false
        findings.push(
          autoFinding({
            severity: "error",
            category: "events",
            wcaArea: "events",
            title: `Invalid format for ${roundName}`,
            location: roundName,
            evidence: `Currently set to ${formatLabel}; allowed formats are ${spec.validFormats.map((f) => FORMAT_LABELS[f]).join(", ")}.`,
            reference: "WCA Regulation 9b",
            recommendation: `Change ${roundName} to an official format for ${spec.name}.`,
          })
        )
      }

      if (r.timeLimit == null) {
        eventsClean = false
        findings.push(
          autoFinding({
            severity: "error",
            category: "events",
            wcaArea: "events",
            title: `Missing time limit for ${roundName}`,
            location: roundName,
            evidence: `${roundName} doesn't have a time limit configured yet.`,
            reference: "WCA Regulation 9s",
            recommendation: `Set a time limit for ${roundName} on the Events page.`,
          })
        )
      } else if (
        spec !== undefined &&
        !spec.allowCumulative &&
        r.timeLimit.cumulativeRoundIds.length > 0
      ) {
        eventsClean = false
        findings.push(
          autoFinding({
            severity: "error",
            category: "events",
            wcaArea: "events",
            title: `Cumulative time limit not allowed for ${spec.name}`,
            location: roundName,
            evidence: `${roundName} uses ${formatCentiseconds(r.timeLimit.centiseconds)} cumulative across ${r.timeLimit.cumulativeRoundIds.map(formatRoundLabel).join(", ")}.`,
            reference: "WCA Regulation A1a2",
            recommendation: `Switch ${roundName} to a per-attempt time limit.`,
          })
        )
      }

      if (r.cutoff != null) {
        const cutoffMap = spec?.cutoffAttempts
        const allowedAttempts =
          cutoffMap !== undefined && Object.hasOwn(cutoffMap, r.format)
            ? cutoffMap[r.format]
            : undefined
        if (spec !== undefined && allowedAttempts === undefined) {
          eventsClean = false
          findings.push(
            autoFinding({
              severity: "error",
              category: "events",
              wcaArea: "events",
              title: `Cutoff not allowed for ${roundName}`,
              location: roundName,
              evidence: `${spec.name} in ${formatLabel} format cannot have a cutoff.`,
              reference: "WCA Regulation 9b",
              recommendation: `Remove the cutoff from ${roundName}.`,
            })
          )
        } else if (
          allowedAttempts !== undefined &&
          !allowedAttempts.includes(r.cutoff.numberOfAttempts)
        ) {
          eventsClean = false
          findings.push(
            autoFinding({
              severity: "error",
              category: "events",
              wcaArea: "events",
              title: `Invalid cutoff attempts for ${roundName}`,
              location: roundName,
              evidence: `Set to ${String(r.cutoff.numberOfAttempts)} attempts; must be ${allowedAttempts.join(" or ")}.`,
              reference: "WCA Regulation 9b",
              recommendation: `Change cutoff attempts for ${roundName} to ${allowedAttempts.join(" or ")}.`,
            })
          )
        }
        if (roundNum >= 2) {
          eventsClean = false
          const roundLabel =
            roundNum === event.rounds.length
              ? `${spec?.name ?? event.id} Final`
              : roundName
          findings.push(
            autoFinding({
              severity: "warning",
              category: "events",
              wcaArea: "events",
              title: `Later-round cutoff in ${roundLabel}`,
              location: roundName,
              evidence: `Cutoff is ${formatCentiseconds(r.cutoff.resultValue)} in ${String(r.cutoff.numberOfAttempts)} attempt${r.cutoff.numberOfAttempts === 1 ? "" : "s"}.`,
              reference: "Past WCAT guidance (later-round cutoffs)",
              recommendation:
                "Confirm this is intentional — cutoffs are usually avoided after round 1.",
            })
          )
        }
      }

      // Dual rounds (Reg 9v)
      const linked = r.linkedRounds ?? []
      if (linked.length > 0 && r.id === linked[0]) {
        for (const partnerId of linked.slice(1)) {
          const partner = roundsById.get(partnerId)
          const partnerName = formatRoundLabel(partnerId)
          if (
            roundNum !== 1 ||
            partner === undefined ||
            roundNumberFromId(partner.id) !== 2
          ) {
            eventsClean = false
            findings.push(
              autoFinding({
                severity: "error",
                category: "events",
                wcaArea: "events",
                title: `Invalid Dual Rounds for ${formatEventLabel(event.id)}`,
                location: linked.map(formatRoundLabel).join(", "),
                evidence: `Linked rounds (${linked.map(formatRoundLabel).join(", ")}) may only include the first two rounds.`,
                reference: "WCA Regulation 9v1",
                recommendation: "Link only round 1 and round 2 as Dual Rounds.",
              })
            )
          } else if (
            partner.format !== r.format ||
            JSON.stringify(partner.cutoff ?? null) !==
              JSON.stringify(r.cutoff ?? null) ||
            JSON.stringify(partner.timeLimit ?? null) !==
              JSON.stringify(r.timeLimit ?? null)
          ) {
            eventsClean = false
            findings.push(
              autoFinding({
                severity: "error",
                category: "events",
                wcaArea: "events",
                title: `Dual Rounds don't match for ${formatEventLabel(event.id)}`,
                location: `${roundName}, ${partnerName}`,
                evidence: `${roundName} and ${partnerName} must use the exact same format, cutoff, and time limit.`,
                reference: "WCA Regulation 9v3",
                recommendation:
                  "Update both rounds so their format, cutoff, and time limit match.",
              })
            )
          }
        }
      }

      // Advancement condition for non-dual subsequent rounds
      const srcParsed = participationSourceSchema.safeParse(
        r.participationRuleset.participationSource
      )
      const isSecondDualRound = linked.length >= 2 && r.id === linked[1]
      if (
        roundNum >= 2 &&
        !isSecondDualRound &&
        srcParsed.success &&
        srcParsed.data.type === "round" &&
        srcParsed.data.resultCondition == null
      ) {
        const prevRound = roundsById.get(`${event.id}-r${String(roundNum - 1)}`)
        if (prevRound !== undefined) {
          eventsClean = false
          findings.push(
            autoFinding({
              severity: "error",
              category: "events",
              wcaArea: "events",
              title: `Missing advancement condition for ${roundName}`,
              location: roundName,
              evidence: `No advancement target is set for moving into ${roundName}.`,
              reference: "Announcement Criteria 7.1.2",
              recommendation: `Set the advancement condition for ${roundName} on the Events page.`,
            })
          )
        }
      }

      const matchingSlots = topLevelActivities.filter(
        (a) => a.activityCode === r.id
      )
      roundSummaries.push({
        id: r.id,
        format: r.format,
        formatLabel,
        timeLimit:
          r.timeLimit != null
            ? {
                formatted: formatCentiseconds(r.timeLimit.centiseconds),
                centiseconds: r.timeLimit.centiseconds,
                cumulative: r.timeLimit.cumulativeRoundIds.length > 0,
                cumulativeRoundIds: r.timeLimit.cumulativeRoundIds,
              }
            : null,
        cutoff:
          r.cutoff != null
            ? {
                numberOfAttempts: r.cutoff.numberOfAttempts,
                formatted: formatCentiseconds(r.cutoff.resultValue),
                resultValue: r.cutoff.resultValue,
              }
            : null,
        ...(linked.length > 0 ? { linkedRounds: linked } : {}),
        participationSource: r.participationRuleset.participationSource,
        scheduledSlots: matchingSlots.map((s) => ({
          venue: s.venueName,
          room: s.roomName,
          startUtc: formatUtc(s.startMs),
          endUtc: formatUtc(s.endMs),
          startLocal: formatLocal(s.startMs, primaryTimeZone),
          endLocal: formatLocal(s.endMs, primaryTimeZone),
          durationMinutes: s.durationMinutes,
        })),
      })
    }

    eventSummaries.push({
      id: event.id,
      name: spec?.name ?? `UNOFFICIAL (${event.id})`,
      official: spec !== undefined,
      isMainEvent: mainEventId === event.id,
      rounds: roundSummaries,
    })
  }
  if (eventsClean && data.events.length > 0) {
    passedChecks.push("Official events, formats, cutoffs & main event")
  }

  // 4. Schedule Coverage, Empty Stages, Day Spans & MBLD Submission
  const scheduledRoundCodes = new Set(
    topLevelActivities
      .map((a) => baseRoundIdFromActivityCode(a.activityCode))
      .filter((code): code is string => code !== null)
  )
  const unscheduledRounds = [...allRounds.keys()].filter(
    (roundId) => !scheduledRoundCodes.has(roundId)
  )
  if (unscheduledRounds.length > 0) {
    scheduleClean = false
    findings.push(
      autoFinding({
        severity: "error",
        category: "schedule",
        wcaArea: "schedule",
        title: `Round(s) missing from schedule (${String(unscheduledRounds.length)})`,
        location: "Schedule tab",
        evidence: `Not yet placed on the schedule: ${unscheduledRounds.map(formatRoundLabel).join(", ")}.`,
        reference: "Announcement Criteria 8.5",
        recommendation:
          "Add scheduled timeframes for every planned round (or request an incomplete-schedule exception from WCAT).",
      })
    )
  }

  const orphanScheduledRounds = [...scheduledRoundCodes].filter(
    (code) => !allRounds.has(code)
  )
  if (orphanScheduledRounds.length > 0) {
    scheduleClean = false
    findings.push(
      autoFinding({
        severity: "error",
        category: "schedule",
        wcaArea: "schedule",
        title: "Schedule lists round(s) not in Events tab",
        location: "Schedule tab",
        evidence: `Scheduled without a matching round on the Events page: ${orphanScheduledRounds.map(formatRoundLabel).join(", ")}.`,
        reference: "Announcement Criteria 7.2, 8.5",
        recommendation:
          "Remove the stray scheduled activity or add the matching round in the Events tab.",
      })
    )
  }

  const emptyStages: string[] = []
  for (const v of data.schedule.venues) {
    for (const room of v.rooms) {
      if (room.activities.length === 0) {
        emptyStages.push(`${v.name} / ${room.name}`)
      }
    }
  }
  if (emptyStages.length > 0) {
    scheduleClean = false
    findings.push(
      autoFinding({
        severity: "warning",
        category: "schedule",
        wcaArea: "schedule",
        title: "Empty stage(s) on the schedule",
        location: emptyStages.join(", "),
        evidence: `No events scheduled on: ${emptyStages.join(", ")}.`,
        reference: "Past WCAT feedback (schedule completeness)",
        recommendation:
          "Populate events on the empty stage(s) or remove unused rooms before submission.",
      })
    )
  }

  if (startDate !== undefined && endDate !== undefined) {
    const startMs = parseUtcMidnight(startDate)
    const endMs = parseUtcMidnight(endDate)
    if (startMs !== null && endMs !== null) {
      const expectedDays = Math.round((endMs - startMs) / MS_PER_DAY) + 1
      if (expectedDays !== data.schedule.numberOfDays) {
        scheduleClean = false
        findings.push(
          autoFinding({
            severity: "error",
            category: "schedule",
            wcaArea: "schedule",
            title: "Schedule day count does not match competition dates",
            location: "Schedule tab",
            evidence: `${formatReadableDateOnly(startDate)} to ${formatReadableDateOnly(endDate)} spans ${String(expectedDays)} day${expectedDays === 1 ? "" : "s"}, while the schedule is set to ${String(data.schedule.numberOfDays)}.`,
            reference:
              "WCA Competition Requirements 5 & Announcement Criteria 8.5",
            recommendation:
              "Update the competition dates or schedule number of days so they match.",
          })
        )
      }
    }
  }

  const officialActsByDay = new Map<
    string,
    { minStart: number; maxEnd: number }
  >()
  for (const act of topLevelActivities) {
    const eventId = eventIdFromActivityCode(act.activityCode)
    if (eventId === null || getOfficialSpec(eventId) === undefined) continue
    const dayKey = formatInTimeZone(
      new Date(act.startMs),
      primaryTimeZone,
      "yyyy-MM-dd"
    )
    const existing = officialActsByDay.get(dayKey)
    if (existing !== undefined) {
      existing.minStart = Math.min(existing.minStart, act.startMs)
      existing.maxEnd = Math.max(existing.maxEnd, act.endMs)
    } else {
      officialActsByDay.set(dayKey, {
        minStart: act.startMs,
        maxEnd: act.endMs,
      })
    }
  }
  const orderedDays = [...officialActsByDay.entries()].sort(([a], [b]) =>
    a.localeCompare(b)
  )
  const daySpans: DaySpanFact[] = []
  for (let i = 0; i < orderedDays.length; i++) {
    const [day, span] = orderedDays[i]
    const hours = roundToOneDecimal((span.maxEnd - span.minStart) / MS_PER_HOUR)
    daySpans.push({
      day,
      firstStartLocal: formatLocal(span.minStart, primaryTimeZone),
      lastEndLocal: formatLocal(span.maxEnd, primaryTimeZone),
      spanHours: hours,
    })
    if (hours > 16) {
      const readableDay = formatReadableDateOnly(day)
      scheduleClean = false
      findings.push(
        autoFinding({
          severity: "error",
          category: "schedule",
          wcaArea: "schedule",
          title: `Schedule day exceeds 16 hours (${readableDay})`,
          location: `Schedule (${readableDay})`,
          evidence: `Events run for ${String(hours)} hours, from ${formatReadableTime(span.minStart, primaryTimeZone)} to ${formatReadableTime(span.maxEnd, primaryTimeZone)}.`,
          reference: "Announcement Criteria 8.4",
          recommendation:
            "Shorten the day or include at least a 9-hour break so official events do not exceed 16 hours.",
        })
      )
    }
    if (i > 0) {
      const prev = orderedDays[i - 1][1]
      const breakHours = roundToOneDecimal(
        (span.minStart - prev.maxEnd) / MS_PER_HOUR
      )
      if (breakHours < 9) {
        const readableDay = formatReadableDateOnly(day)
        const readablePrevDay = formatReadableDateOnly(orderedDays[i - 1][0])
        scheduleClean = false
        findings.push(
          autoFinding({
            severity: "error",
            category: "schedule",
            wcaArea: "schedule",
            title: `Overnight break under 9 hours before ${readableDay}`,
            location: `Schedule (${readablePrevDay} → ${readableDay})`,
            evidence: `Only ${String(breakHours)} hours between the end of ${readablePrevDay} and start of ${readableDay}.`,
            reference: "Announcement Criteria 8.4",
            recommendation:
              "Leave at least a 9-hour break between competition days.",
          })
        )
      }
    }
  }

  // Multi-Blind submission checks
  const mbldRounds = topLevelActivities.filter(
    (a) => eventIdFromActivityCode(a.activityCode) === "333mbf"
  )
  const submissionSlots = topLevelActivities.filter(isSubmissionActivity)
  const mbldFacts: MbldFact[] = []
  let mbldSlotClean = true
  if (mbldRounds.length > 0) {
    findings.push(
      autoFinding({
        severity: "manual",
        category: "policy",
        wcaArea: "events",
        title: "Verify early puzzle submission checkbox for Multi-Blind",
        location: "Events / Registration settings (not exposed in API)",
        evidence:
          "This competition offers 3x3x3 Multi-Blind, and the WCA API does not expose the early puzzle submission checkbox setting.",
        reference: "Announcement Criteria 10.1 & past WCAT checks",
        recommendation:
          "Confirm the early puzzle submission checkbox is enabled on the WCA website if competitors submit puzzles before the attempt.",
      })
    )
    for (const mbld of mbldRounds) {
      const mbldDay = formatInTimeZone(
        new Date(mbld.startMs),
        primaryTimeZone,
        "yyyy-MM-dd"
      )
      const matchingSubs = submissionSlots.filter((sub) => {
        const subDay = formatInTimeZone(
          new Date(sub.startMs),
          primaryTimeZone,
          "yyyy-MM-dd"
        )
        return subDay === mbldDay && sub.startMs < mbld.startMs
      })
      if (matchingSubs.length === 0) {
        const mbldLabel = formatRoundLabel(mbld.activityCode)
        scheduleClean = false
        mbldSlotClean = false
        findings.push(
          autoFinding({
            severity: "warning",
            category: "schedule",
            wcaArea: "schedule",
            title: "No Multi-Blind cube submission slot found",
            location: `Schedule (${mbldLabel}, ${formatReadableDateOnly(mbldDay)})`,
            evidence: `${mbldLabel} starts at ${formatReadableDate(mbld.startMs, primaryTimeZone)}, with no cube submission slot earlier that day.`,
            reference: "WCA Regulation H1a & past WCAT checks",
            recommendation:
              "Add a dedicated Multi-Blind puzzle submission slot before the attempt (or note clearly if submission happens inside an extra slot).",
          })
        )
      }
      const overlapping3x3: string[] = []
      const between3x3: string[] = []
      for (const sub of matchingSubs) {
        for (const other of topLevelActivities) {
          const otherEventId = eventIdFromActivityCode(other.activityCode)
          if (otherEventId === null || otherEventId === "333mbf") continue
          if (getOfficialSpec(otherEventId)?.uses3x3Cube !== true) continue
          if (isOverlap(sub, other)) {
            overlapping3x3.push(other.name)
          } else if (
            other.startMs >= sub.endMs &&
            other.startMs < mbld.startMs
          ) {
            between3x3.push(other.name)
          }
        }
        if (overlapping3x3.length > 0) {
          scheduleClean = false
          mbldSlotClean = false
          findings.push(
            autoFinding({
              severity: "warning",
              category: "schedule",
              wcaArea: "schedule",
              title: "Multi-Blind submission overlaps 3x3 event",
              location: `Schedule (${sub.name})`,
              evidence: `${sub.name} (${formatReadableDate(sub.startMs, primaryTimeZone)}) overlaps with: ${[...new Set(overlapping3x3)].join(", ")}.`,
              reference: "Past WCAT guidance (MBLD submission conflicts)",
              recommendation:
                "Shift the Multi-Blind submission slot so competitors are not using their 3x3 cubes at the same time (especially One-Handed).",
            })
          )
        }
        if (between3x3.length > 0) {
          const mbldLabel = formatRoundLabel(mbld.activityCode)
          scheduleClean = false
          mbldSlotClean = false
          findings.push(
            autoFinding({
              severity: "warning",
              category: "schedule",
              wcaArea: "schedule",
              title: "3x3 event scheduled between MBLD submission and attempt",
              location: `Schedule (${mbldLabel})`,
              evidence: `Between "${sub.name}" and ${mbldLabel}, these 3x3-cube events run: ${[...new Set(between3x3)].join(", ")}.`,
              reference: "Past WCAT guidance (MBLD cube retention)",
              recommendation:
                "Confirm competitors will have spare 3x3 cubes or move the submission slot after those 3x3 events.",
            })
          )
        }
      }
      mbldFacts.push({
        round: mbld.activityCode,
        startLocal: formatLocal(mbld.startMs, primaryTimeZone),
        submissionSlots: matchingSubs.map((s) => ({
          name: s.name,
          startLocal: formatLocal(s.startMs, primaryTimeZone),
          endLocal: formatLocal(s.endMs, primaryTimeZone),
        })),
        overlapping3x3Events: [...new Set(overlapping3x3)],
        between3x3Events: [...new Set(between3x3)],
      })
    }
    if (mbldSlotClean) {
      passedChecks.push("Multi-Blind submission slot has no 3x3 conflicts")
    }
  }
  if (scheduleClean && data.events.length > 0) {
    passedChecks.push(
      `All ${String(allRounds.size)} round(s) scheduled & day spans valid`
    )
  }

  // 5. Registration, Payments, Deadlines & Guests
  const isFmcOnly = data.events.length === 1 && data.events[0].id === "333fm"
  const minAnnouncementDays =
    isFmcOnly && data.schedule.venues.length > 1 ? 14 : 28
  const startMidnightMs =
    startDate !== undefined ? parseUtcMidnight(startDate) : null
  const announcementRefMs =
    announcedAt !== null ? Date.parse(announcedAt) : reviewedAtMs
  const daysToStart =
    startMidnightMs !== null && !Number.isNaN(announcementRefMs)
      ? roundToOneDecimal((startMidnightMs - announcementRefMs) / MS_PER_DAY)
      : null
  if (daysToStart !== null && daysToStart < minAnnouncementDays) {
    datesClean = false
    findings.push(
      autoFinding({
        severity: "error",
        category: "registration",
        wcaArea: "edit",
        title: `Less than ${String(minAnnouncementDays)} days before competition start`,
        location: "Start date / Announcement date",
        evidence: `${announcedAt !== null ? "Announced" : "Reviewed"} ${String(daysToStart)} days before ${startDate !== undefined ? formatReadableDateOnly(startDate) : "the start date"} (minimum is ${String(minAnnouncementDays)} days).`,
        reference: isFmcOnly
          ? "Announcement Criteria 2.5.1.1"
          : "WCA Competition Requirements 1",
        recommendation:
          "Move the start date forward so the competition is announced within the required window.",
      })
    )
  }

  let hoursToRegOpen: number | null = null
  let regOpenAtZeroSeconds: boolean | null = null
  let isFridayOrWeekendUtc: boolean | null = null
  if (hasText(regOpen)) {
    const regOpenMs = Date.parse(regOpen)
    const refMs = announcedAt !== null ? Date.parse(announcedAt) : reviewedAtMs
    if (!Number.isNaN(regOpenMs) && !Number.isNaN(refMs)) {
      hoursToRegOpen = roundToOneDecimal((regOpenMs - refMs) / MS_PER_HOUR)
      regOpenAtZeroSeconds = new Date(regOpenMs).getUTCSeconds() === 0
      const dow = new Date(reviewedAtMs).getUTCDay()
      isFridayOrWeekendUtc = dow === 5 || dow === 6 || dow === 0

      if (hoursToRegOpen < 48) {
        datesClean = false
        findings.push(
          autoFinding({
            severity: announcedAt !== null ? "error" : "warning",
            category: "registration",
            wcaArea: "edit",
            title: "Registration opens under 48 hours from now/announcement",
            location: "Registration open time",
            evidence: `Registration opens ${formatReadableDate(regOpenMs, primaryTimeZone)}, which is ${String(hoursToRegOpen)}h after ${announcedAt !== null ? `announcement (${formatReadableDate(refMs, primaryTimeZone)})` : `this review (${formatReadableDate(refMs, primaryTimeZone)})`}.`,
            reference: "Announcement Criteria 6.2.1",
            recommendation:
              "Shift registration open to at least 48 hours after expected WCAT announcement in UTC (allow extra buffer for weekend queues and coordinated announcements).",
          })
        )
      } else if (announcedAt === null && hoursToRegOpen < 72) {
        datesClean = false
        findings.push(
          autoFinding({
            severity: "warning",
            category: "registration",
            wcaArea: "edit",
            title: "Tight 48-hour registration opening buffer",
            location: "Registration open time",
            evidence: `Registration opens ${formatReadableDate(regOpenMs, primaryTimeZone)}, ${String(hoursToRegOpen)}h from now${isFridayOrWeekendUtc ? " (submitted on a Friday/weekend)" : ""}.`,
            reference: "Announcement Criteria 6.2.1 & past WCAT queue notes",
            recommendation:
              "Leave extra margin past 48 hours (and beyond :00 seconds for coordinated announcements) so WCAT review delay does not push registration below the 48-hour threshold.",
          })
        )
      }
    }
    if (hasText(regClose)) {
      const regCloseMs = Date.parse(regClose)
      if (
        !Number.isNaN(regOpenMs) &&
        !Number.isNaN(regCloseMs) &&
        regCloseMs <= regOpenMs
      ) {
        datesClean = false
        findings.push(
          autoFinding({
            severity: "error",
            category: "registration",
            wcaArea: "edit",
            title: "Registration closes before or when it opens",
            location: "Registration open / close times",
            evidence: `Opens ${formatReadableDate(regOpenMs, primaryTimeZone)}, closes ${formatReadableDate(regCloseMs, primaryTimeZone)}.`,
            reference: "Announcement Criteria 6.2",
            recommendation:
              "Set registration close strictly after registration open.",
          })
        )
      }
      if (hasText(eventChangeDeadline) && !Number.isNaN(regCloseMs)) {
        const changeMs = Date.parse(eventChangeDeadline)
        if (!Number.isNaN(changeMs) && changeMs < regCloseMs) {
          datesClean = false
          findings.push(
            autoFinding({
              severity: "error",
              category: "registration",
              wcaArea: "edit",
              title: "Event change deadline is before registration closes",
              location: "Event change deadline",
              evidence: `Event change deadline (${formatReadableDate(changeMs, primaryTimeZone)}) is earlier than registration close (${formatReadableDate(regCloseMs, primaryTimeZone)}).`,
              reference: "Announcement Criteria 6.4.1",
              recommendation:
                "Set the event change deadline to registration close or later.",
            })
          )
        }
      }
    }
  }

  const refundDeadlineMs = hasText(refundDeadline)
    ? Date.parse(refundDeadline)
    : Number.NaN
  const waitingListDeadlineMs = hasText(waitingListDeadline)
    ? Date.parse(waitingListDeadline)
    : Number.NaN
  const eventChangeDeadlineMs = hasText(eventChangeDeadline)
    ? Date.parse(eventChangeDeadline)
    : Number.NaN
  if (
    hasText(refundDeadline) &&
    hasText(waitingListDeadline) &&
    !Number.isNaN(refundDeadlineMs) &&
    !Number.isNaN(waitingListDeadlineMs) &&
    refundDeadlineMs !== waitingListDeadlineMs
  ) {
    datesClean = false
    findings.push(
      autoFinding({
        severity: "warning",
        category: "registration",
        wcaArea: "edit",
        title: "Refund and waiting list deadlines differ",
        location: "Refund / Waiting list deadlines",
        evidence: `Refund deadline is ${formatReadableDate(refundDeadline, primaryTimeZone)}, waiting list deadline is ${formatReadableDate(waitingListDeadline, primaryTimeZone)}.`,
        reference: "Announcement Criteria 6.5.2.2",
        recommendation:
          "Align the waiting list acceptance deadline with the refund deadline (or confirm the difference is intentional and clearly explained).",
      })
    )
  }
  if (
    hasText(refundDeadline) &&
    hasText(eventChangeDeadline) &&
    !Number.isNaN(refundDeadlineMs) &&
    !Number.isNaN(eventChangeDeadlineMs) &&
    refundDeadlineMs !== eventChangeDeadlineMs &&
    startMidnightMs !== null &&
    eventChangeDeadlineMs < startMidnightMs
  ) {
    datesClean = false
    findings.push(
      autoFinding({
        severity: "warning",
        category: "registration",
        wcaArea: "edit",
        title: "Refund and event change deadlines differ",
        location: "Refund / Event change deadlines",
        evidence: `Refund deadline is ${formatReadableDate(refundDeadline, primaryTimeZone)}, event change deadline is ${formatReadableDate(eventChangeDeadline, primaryTimeZone)}.`,
        reference: "Announcement Criteria 6.6.2.1",
        recommendation:
          "Align the refund deadline with the event change deadline unless the event change deadline is during the competition.",
      })
    )
  }
  if (
    useWcaReg === true &&
    baseEntryFee !== undefined &&
    baseEntryFee > 0 &&
    usingPaymentIntegrations === false
  ) {
    datesClean = false
    findings.push(
      autoFinding({
        severity: "error",
        category: "registration",
        wcaArea: "edit",
        title: "Paid competition has no payment integration connected",
        location: "Registration & payment settings",
        evidence: `Base entry fee is ${String(baseEntryFee / 100)} ${currencyCode ?? ""}, but no payment integration is connected.`,
        reference: "Announcement Criteria 6.3 & past WCAT holds",
        recommendation:
          "Connect Stripe (or the relevant payment integration) and verify clear payment instructions appear on the competition pages.",
      })
    )
  }
  if (
    guestsEnabled === true &&
    (guestEntryStatus === "unclear" ||
      (guestEntryStatus === "restricted" && guestsLimit == null))
  ) {
    datesClean = false
    findings.push(
      autoFinding({
        severity: "warning",
        category: "registration",
        wcaArea: "edit",
        title: "Guest entry status or limit is unclear",
        location: "Guest entry settings",
        evidence: `Guests are enabled, guest entry status is "${guestEntryStatus}", and the guest limit per competitor is ${guestsLimit == null ? "not set" : String(guestsLimit)}.`,
        reference: "Announcement Criteria 5.4 & 6.1.1",
        recommendation:
          "Set a clear guest entry status and per-competitor guest limit to match your Spectators/General info wording.",
      })
    )
  }
  if (datesClean && hasText(regOpen)) {
    passedChecks.push("Announcement window, 48h UTC buffer & deadlines")
  }

  // 6. Tabs & Information Text Signals
  const textSources = [
    { label: "Information", text: information },
    ...data.tabs.map((t) => ({ label: `${t.name} tab`, text: t.content })),
  ]
  const wcaLiveLinks: LinkHit[] = []
  const discordLinks: LinkHit[] = []
  const groupsLinks: LinkHit[] = []
  const allUrls: LinkHit[] = []
  const unofferedEventMentions: UnofferedEventMention[] = []
  const seenStaleEvent = new Set<string>()
  const offeredSet = new Set(data.competition.event_ids)

  for (const src of textSources) {
    for (const m of src.text.matchAll(WCA_LIVE_URL)) {
      wcaLiveLinks.push({ location: src.label, url: m[0] })
    }
    for (const m of src.text.matchAll(DISCORD_INVITE_URL)) {
      discordLinks.push({ location: src.label, url: m[0] })
    }
    for (const m of src.text.matchAll(COMPETITION_GROUPS_URL)) {
      groupsLinks.push({ location: src.label, url: m[0] })
    }
    for (const m of src.text.matchAll(GENERIC_URL)) {
      allUrls.push({ location: src.label, url: m[0] })
    }
    for (const { eventId, pattern } of STALE_EVENT_PATTERNS) {
      if (offeredSet.has(eventId)) continue
      const match = pattern.exec(src.text)
      const spec = getOfficialSpec(eventId)
      if (
        match !== null &&
        spec !== undefined &&
        !seenStaleEvent.has(`${eventId}:${src.label}`)
      ) {
        seenStaleEvent.add(`${eventId}:${src.label}`)
        unofferedEventMentions.push({
          eventId,
          eventName: spec.name,
          location: src.label,
          snippet: snippetAround(src.text, match.index, match[0].length),
        })
      }
    }
  }

  if (scoretakingSoftware === "internal" && wcaLiveLinks.length > 0) {
    tabsClean = false
    const locations = [...new Set(wcaLiveLinks.map((l) => l.location))].join(
      ", "
    )
    findings.push(
      autoFinding({
        severity: "warning",
        category: "tabs",
        wcaArea: "tabs",
        title: "WCA Live linked while ILR scoretaking is selected",
        location: locations,
        evidence: `This competition uses Integrated Live Results (ILR), but ${locations} links to WCA Live (${wcaLiveLinks[0].url}).`,
        reference: "Past WCAT feedback (ILR vs WCA Live)",
        recommendation:
          "Replace WCA Live links with the integrated live results (ILR) link or confirm scoretaking software selection.",
      })
    )
  }
  if (scoretakingSoftware === "internal" && groupsLinks.length > 0) {
    tabsClean = false
    const locations = [...new Set(groupsLinks.map((l) => l.location))].join(
      ", "
    )
    findings.push(
      autoFinding({
        severity: "warning",
        category: "tabs",
        wcaArea: "tabs",
        title: "External Competition Groups link alongside ILR",
        location: locations,
        evidence: `This competition uses Integrated Live Results (ILR), but ${locations} links to an external Competition Groups page (${groupsLinks[0].url}).`,
        reference: "Past WCAT feedback (ILR vs external links)",
        recommendation:
          "Confirm whether groups should stay on Competition Groups or be linked via ILR instead.",
      })
    )
  }
  for (const mention of unofferedEventMentions) {
    tabsClean = false
    findings.push(
      autoFinding({
        severity: "warning",
        category: "tabs",
        wcaArea: mention.location === "Information" ? "edit" : "tabs",
        title: `Possible leftover text for unoffered ${mention.eventName}`,
        location: mention.location,
        evidence: `${mention.location} mentions ${mention.eventName} ("${mention.snippet}"), which is not in this competition's events.`,
        reference: "Past WCAT feedback (stale template text)",
        recommendation: `Remove the ${mention.eventName} reference if leftover from a template, or confirm why it is mentioned.`,
      })
    )
  }
  if (tabsClean) {
    passedChecks.push("No stale unoffered-event text or ILR/WCA Live mismatch")
  }

  return {
    findings,
    passedChecks,
    facts: {
      reviewedAtUtc: formatUtc(reviewedAtMs),
      reviewedAtLocal: formatLocal(reviewedAtMs, primaryTimeZone),
      primaryTimeZone,
      timing: {
        startDate: startDate ?? null,
        endDate: endDate ?? null,
        announcedAtUtc: announcedAt !== null ? formatUtc(announcedAt) : null,
        daysToStartFromReviewOrAnnouncement: daysToStart,
        minAnnouncementDaysRequired: minAnnouncementDays,
        registrationOpenUtc: hasText(regOpen) ? formatUtc(regOpen) : null,
        registrationOpenLocal: hasText(regOpen)
          ? formatLocal(regOpen, primaryTimeZone)
          : null,
        registrationCloseUtc: hasText(regClose) ? formatUtc(regClose) : null,
        registrationCloseLocal: hasText(regClose)
          ? formatLocal(regClose, primaryTimeZone)
          : null,
        hoursToRegistrationOpen: hoursToRegOpen,
        registrationOpenAtZeroSeconds: regOpenAtZeroSeconds,
        submittedFridayOrWeekendUtc: isFridayOrWeekendUtc,
        waitingListDeadlineUtc: hasText(waitingListDeadline)
          ? formatUtc(waitingListDeadline)
          : null,
        refundDeadlineUtc: hasText(refundDeadline)
          ? formatUtc(refundDeadline)
          : null,
        eventChangeDeadlineUtc: hasText(eventChangeDeadline)
          ? formatUtc(eventChangeDeadline)
          : null,
      },
      naming: {
        id,
        name,
        nameLength: name.length,
        shortName: shortName ?? null,
        shortNameLength: shortName?.length ?? null,
        expectedIdFromShortName: shortName?.replaceAll(" ", "") ?? null,
        city: city ?? null,
        startYear: startYear ?? null,
      },
      pins: {
        main:
          mainLat !== undefined && mainLng !== undefined
            ? { lat: mainLat, lng: mainLng }
            : null,
        scheduleVenues: data.schedule.venues.map((v, i) => ({
          name: v.name,
          lat:
            v.latitudeMicrodegrees !== null
              ? v.latitudeMicrodegrees / 1_000_000
              : null,
          lng:
            v.longitudeMicrodegrees !== null
              ? v.longitudeMicrodegrees / 1_000_000
              : null,
          distanceFromMainMeters: pinDistances[i]?.distanceMeters ?? null,
        })),
      },
      scoretaking: {
        raw: scoretakingSoftware ?? null,
        label:
          scoretakingSoftware === "internal"
            ? "Integrated Live Results (ILR)"
            : scoretakingSoftware === "wca_live"
              ? "WCA Live"
              : (scoretakingSoftware ?? "unknown"),
      },
      events: eventSummaries,
      scheduleDaySpans: daySpans,
      mbld: mbldFacts,
      extractedLinks: {
        wcaLiveLinks,
        discordLinks,
        groupsLinks,
        totalUrls: allUrls.length,
      },
      unofferedEventMentions,
      notExposedInWcaApi: [
        "early_puzzle_submission checkbox setting",
        "organizer/delegate pre-registration list (<=20% rule)",
        "live external URL reachability (Discord invites, external websites)",
        "actual street-level Google Maps pin accuracy",
        "logo copyright/licensing status",
        "30 km / 5-day proximity to other competitions",
        "station counts, group sizes, and expected attendance",
      ],
    },
  }
}
