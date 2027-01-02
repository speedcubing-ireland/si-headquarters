import type { Infer } from "convex/values"
import { organisationConfig } from "@/config/lib/organisation"
import {
  embedField,
  EMBED_COLOR,
  truncateDiscordPreview,
} from "@/convex/notifications/embeds"
import {
  notificationFooterText,
  notificationIconUrl,
} from "@/convex/notifications/branding"
import type {
  catchUpItem,
  NotificationEvent,
  ResolvedNotificationDraft,
} from "@/convex/notifications/validators"
import type { DiscordPauseSettings } from "@/convex/settings/validators"
import { mainSiteUrl } from "@/convex/urls"

export type CatchUpItem = Infer<typeof catchUpItem>

/** Discord allows 4096 characters in an embed description, one embed here. */
export const CATCH_UP_MESSAGE_LIMIT = 4000
const DETAIL_LIMIT = 1500
const NAME_LIMIT = 200

/** Kinds whose embed description says something its fields don't. */
const KINDS_WITH_DESCRIPTION = new Set<NotificationEvent["kind"]>([
  "competitionCancelled",
  "wcaLinkBroken",
])

/** Kinds whose fields don't already say who did it. */
const KINDS_WITH_ACTOR = new Set<NotificationEvent["kind"]>([
  "commentAdded",
  "phaseChanged",
  "sponsorSet",
  "taskStatusChanged",
  "updatePublished",
])

// The due date `taskDraftShell` adds to every task embed. The catch-up shows
// the date as it stands when it is sent, so the one from back then is dropped.
const DUE_CONTEXT_FIELD = embedField(":calendar_spiral:", "Due", "").name

/** The parts of a message that the catch-up repeats, in plain lines. */
export function summariseDraft(
  event: NotificationEvent,
  draft: ResolvedNotificationDraft
) {
  const separator = draft.fallbackText.indexOf(": ")
  const label =
    separator === -1 ? "Update" : draft.fallbackText.slice(0, separator)
  const subject =
    separator === -1
      ? draft.fallbackText
      : draft.fallbackText.slice(separator + 2)

  const embed = draft.embeds.at(0)
  const fields = (embed?.fields ?? []).filter(
    ({ name }) => name !== DUE_CONTEXT_FIELD
  )
  const parts =
    event.kind === "taskDueSoon"
      ? [`Due **${event.dueDate}**`]
      : fields.map(({ name, value }) =>
          fields.length === 1
            ? value
            : `${name.replace(/^:\w+:\s*/, "")}: ${value}`
        )
  if (KINDS_WITH_DESCRIPTION.has(event.kind)) {
    parts.unshift(embed?.description ?? "")
  }
  const author = embed?.author?.name
  if (
    KINDS_WITH_ACTOR.has(event.kind) &&
    author !== undefined &&
    author !== notificationFooterText()
  ) {
    parts.unshift(author)
  }

  return {
    label,
    subject,
    detail: truncateDiscordPreview(
      [draft.plainText?.content ?? "", ...parts]
        .map((part) => part.replace(/\s+/g, " ").trim())
        .filter((part) => part !== "")
        .join(" · "),
      DETAIL_LIMIT
    ),
    url: draft.plainText?.url ?? embed?.url ?? mainSiteUrl("/"),
  }
}

function groupHeading(item: CatchUpItem): string {
  const name = truncateDiscordPreview(item.subject, NAME_LIMIT).replace(
    /[[\]\\]/g,
    "\\$&"
  )
  const notes = [
    ...(item.rootName === null
      ? []
      : [truncateDiscordPreview(item.rootName, NAME_LIMIT)]),
    ...(item.taskState === "done" ? [":white_check_mark: now done"] : []),
    ...(item.taskState === "cancelled" ? ["now cancelled"] : []),
    ...(item.taskState === "deleted" ? ["since deleted"] : []),
    ...(item.taskState === "open" && item.dueDate !== null
      ? [`due ${item.dueDate}`]
      : []),
  ]
  return [`**[${name}](${item.url})**`, ...notes].join(" · ")
}

function itemLine(item: CatchUpItem): string {
  const when = `<t:${String(Math.floor(item.occurredAt / 1000))}:f>`
  return `• ${item.label}${item.detail === "" ? "" : `: ${item.detail}`} (${when})`
}

const periodDate = new Intl.DateTimeFormat(organisationConfig.regional.locale, {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
  year: "numeric",
})

/** The pause's dates as people write them, such as "24 Dec 2026 to 3 Jan 2027". */
export function pausePeriod(pause: DiscordPauseSettings): string {
  return [pause.startDate, pause.endDate]
    .map((date) => periodDate.format(new Date(`${date}T00:00:00Z`)))
    .join(" to ")
}

export interface CatchUpMessage<Item extends CatchUpItem> {
  description: string
  items: Item[]
}

/**
 * Lays held messages out as Discord messages: what needs the reader first, then
 * everything else, with one heading per task, competition or project. An item
 * is never split across two messages, so once Discord accepts a message exactly
 * its `items` have been delivered.
 */
export function layoutCatchUp<Item extends CatchUpItem>(
  items: readonly Item[]
): CatchUpMessage<Item>[] {
  const groups = new Map<string, Item[]>()
  for (const item of items) {
    groups.set(item.url, [...(groups.get(item.url) ?? []), item])
  }
  const needsAttention = (group: Item[]) =>
    group.some((item) => item.needsAttention && item.taskState === "open")
  const all = [...groups.values()]
  const sections = [
    {
      title: "__**Needs your attention**__",
      groups: all.filter((group) => needsAttention(group)),
    },
    {
      title: "__**What happened**__",
      groups: all.filter((group) => !needsAttention(group)),
    },
  ]

  const messages: CatchUpMessage<Item>[] = []
  let message: CatchUpMessage<Item> = { description: "", items: [] }
  for (const section of sections) {
    let sectionShown = false
    for (const group of section.groups) {
      let headingShown = false
      for (const item of group) {
        const addition = () =>
          [
            ...(sectionShown ? [] : ["", section.title]),
            ...(headingShown ? [] : ["", groupHeading(item)]),
            itemLine(item),
          ].join("\n")
        if (
          message.items.length > 0 &&
          message.description.length + addition().length + 1 >
            CATCH_UP_MESSAGE_LIMIT
        ) {
          messages.push(message)
          message = { description: "", items: [] }
          sectionShown = false
          headingShown = false
        }
        message.description =
          `${message.description}\n${addition()}`.trimStart()
        message.items.push(item)
        sectionShown = true
        headingShown = true
      }
    }
  }
  if (message.items.length > 0) messages.push(message)
  return messages
}

export function catchUpDraft(
  target: ResolvedNotificationDraft["target"],
  description: string,
  options: { period: string | null; continued: boolean }
): ResolvedNotificationDraft {
  const title = `While Discord was paused${options.period === null ? "" : ` (${options.period})`}`
  return {
    target,
    fallbackText: title,
    embeds: [
      {
        title: options.continued ? `${title}, continued` : title,
        description,
        color: EMBED_COLOR.normal,
        author: {
          name: notificationFooterText(),
          iconUrl: notificationIconUrl(),
        },
      },
    ],
    buttons: [{ kind: "url", label: "Open HQ", url: mainSiteUrl("/") }],
  }
}
