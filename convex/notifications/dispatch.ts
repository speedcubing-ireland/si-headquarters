"use node"

import type { FunctionReturnType } from "convex/server"
import { v } from "convex/values"
import { z } from "zod"
import { internal } from "@/convex/_generated/api"
import { internalAction, type ActionCtx } from "@/convex/_generated/server"
import {
  type NotificationAttachmentRequest,
  type NotificationEvent,
  notificationEvent,
  type ResolvedNotificationDraft,
} from "@/convex/notifications/validators"
import {
  DISCORD_CUSTOM_ID_LIMIT,
  encodeNotificationAction,
} from "@/convex/notifications/actionCodec"
import {
  catchUpDraft,
  layoutCatchUp,
  pausePeriod,
} from "@/convex/notifications/catchUpFormat"
import { resolveDeploymentContext } from "@/convex/deploymentContext"
import { requireConvexEnv } from "@/convex/envTypes"
import {
  notificationFooterText,
  notificationIconUrl,
} from "@/convex/notifications/branding"

const DISCORD_API = "https://discord.com/api/v10"
const DISCORD_EMBED_FOOTER = {
  text: notificationFooterText(),
  icon_url: notificationIconUrl(),
} as const
const DISCORD_MAX_ACTION_ROWS = 5
const DISCORD_MAX_BUTTONS_PER_ROW = 5
const discordIdResponse = z.object({ id: z.string().min(1) })
const discordRateLimit = z.object({ retry_after: z.number().positive() })
const MAX_CATCH_UP_RATE_LIMIT_RETRIES = 3
// Longer waits are left to the next hourly run, so two never overlap.
const MAX_CATCH_UP_RETRY_AFTER_MS = 10 * 60_000
const DELETE_RETRY_DELAYS_MS = [5_000, 30_000, 300_000]

function discordBotToken(): string {
  return requireConvexEnv(
    "DISCORD_BOT_TOKEN",
    "Discord notification dispatch requires DISCORD_BOT_TOKEN to be set."
  )
}

function discordActionSecret(): string {
  return requireConvexEnv(
    "DISCORD_ACTION_SECRET",
    "Discord notification dispatch requires DISCORD_ACTION_SECRET to be set."
  )
}

/** A request Discord answered with an error status. */
class DiscordRequestError extends Error {
  /** How long Discord asked us to wait, when it is rate limiting. */
  readonly retryAfterMs: number | null

  constructor(message: string, retryAfterMs: number | null) {
    super(message)
    this.name = "DiscordRequestError"
    this.retryAfterMs = retryAfterMs
  }
}

async function discordRequestError(action: string, response: Response) {
  return new DiscordRequestError(
    `${action} failed (${String(response.status)}).`,
    response.status === 429 ? await discordRetryAfterMs(response) : null
  )
}

async function createDmChannel(discordUserId: string): Promise<string> {
  const response = await fetch(`${DISCORD_API}/users/@me/channels`, {
    method: "POST",
    headers: {
      Authorization: `Bot ${discordBotToken()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ recipient_id: discordUserId }),
  })
  if (!response.ok) {
    throw await discordRequestError("Discord DM channel creation", response)
  }
  const body = discordIdResponse.safeParse(await response.json())
  if (!body.success) {
    throw new Error("Discord DM channel response did not include an id.")
  }
  return body.data.id
}

async function fetchAttachment(url: string): Promise<Blob | null> {
  try {
    const response = await fetch(url)
    if (!response.ok) return null
    return await response.blob()
  } catch (error) {
    console.warn("Could not fetch notification attachment", error)
    return null
  }
}

async function toDiscordPayload(
  draft: ResolvedNotificationDraft,
  attachedFilenames: ReadonlySet<string>
) {
  const secret = discordActionSecret()
  const deploymentContext = resolveDeploymentContext()
  const sentAt = new Date().toISOString()
  const embeds = draft.embeds.map((embed) => ({
    title: embed.title,
    description: embed.description,
    url: embed.url,
    color: embed.color,
    fields: embed.fields,
    author:
      embed.author !== undefined
        ? {
            name: embed.author.name,
            icon_url: embed.author.iconUrl,
          }
        : undefined,
    footer:
      embed.footer !== undefined
        ? {
            text: embed.footer.text,
            icon_url: embed.footer.iconUrl,
          }
        : DISCORD_EMBED_FOOTER,
    timestamp: embed.timestamp ?? sentAt,
    image:
      embed.imageAttachment !== undefined &&
      attachedFilenames.has(embed.imageAttachment)
        ? { url: `attachment://${embed.imageAttachment}` }
        : undefined,
  }))

  const groupedButtons = new Map<number, typeof draft.buttons>()
  for (const button of draft.buttons) {
    const row = Math.max(0, Math.floor(button.row ?? 0))
    groupedButtons.set(row, [...(groupedButtons.get(row) ?? []), button])
  }
  const components = await Promise.all(
    [...groupedButtons]
      .sort(([left], [right]) => left - right)
      .slice(0, DISCORD_MAX_ACTION_ROWS)
      .map(async ([, buttons]) => ({
        type: 1,
        components: await Promise.all(
          buttons.slice(0, DISCORD_MAX_BUTTONS_PER_ROW).map(async (button) => {
            if (button.kind === "url") {
              return {
                type: 2,
                style: 5,
                label: button.label,
                url: button.url,
              }
            }
            const customId = await encodeNotificationAction(
              button.action,
              secret,
              deploymentContext
            )
            if (customId.length > DISCORD_CUSTOM_ID_LIMIT) {
              throw new Error(
                "Discord notification action payload is too long."
              )
            }
            return {
              type: 2,
              style: button.action.kind === "claimTask" ? 3 : 1,
              label: button.label,
              custom_id: customId,
            }
          })
        ),
      }))
  )

  return {
    content: draft.plainText?.content,
    embeds,
    components,
    allowed_mentions: { parse: [] },
  }
}

interface AttachmentFetchResult {
  index: number
  attachment: NotificationAttachmentRequest
  blob: Blob | null
}

async function sendDiscordMessage(
  channelId: string,
  draft: ResolvedNotificationDraft
) {
  const attachments = draft.attachments ?? []
  const fetchedAttachments: AttachmentFetchResult[] = await Promise.all(
    attachments.map(async (attachment, index) => ({
      index,
      attachment,
      blob: await fetchAttachment(attachment.url),
    }))
  )
  const attachedFiles = fetchedAttachments.filter(
    (entry): entry is AttachmentFetchResult & { blob: Blob } =>
      entry.blob !== null
  )
  const attachedFilenames = new Set(
    attachedFiles.map((entry) => entry.attachment.filename)
  )
  const payload = await toDiscordPayload(draft, attachedFilenames)

  let body: BodyInit
  let headers: HeadersInit = {
    Authorization: `Bot ${discordBotToken()}`,
  }

  if (attachedFiles.length === 0) {
    body = JSON.stringify(payload)
    headers = { ...headers, "Content-Type": "application/json" }
  } else {
    const form = new FormData()
    form.append("payload_json", JSON.stringify(payload))
    for (const file of attachedFiles) {
      form.append(
        `files[${String(file.index)}]`,
        file.blob,
        file.attachment.filename
      )
    }
    body = form
  }

  const response = await fetch(
    `${DISCORD_API}/channels/${channelId}/messages`,
    {
      method: "POST",
      headers,
      body,
    }
  )
  if (!response.ok) {
    throw await discordRequestError("Discord message send", response)
  }
  return response
}

async function resolveChannelId(target: ResolvedNotificationDraft["target"]) {
  return target.kind === "discordChannel"
    ? target.channelId
    : await createDmChannel(target.discordUserId)
}

async function sendDraft(draft: ResolvedNotificationDraft) {
  return await sendDiscordMessage(await resolveChannelId(draft.target), draft)
}

async function recordOverdueSummary(
  ctx: ActionCtx,
  event: Extract<NotificationEvent, { kind: "ownerOverdueSummary" }>,
  channelId: string,
  response: Response
) {
  const message = discordIdResponse.safeParse(await response.json())
  if (!message.success) {
    throw new Error("Discord overdue summary response did not include an id.")
  }

  await ctx.runMutation(
    internal.notifications.due.recordOverdueSummaryMessage,
    {
      ownerId: event.owner.id,
      channelId,
      today: event.today,
      messageId: message.data.id,
    }
  )
}

async function discordRetryAfterMs(response: Response) {
  const header = Number(response.headers.get("Retry-After"))
  const body = discordRateLimit.safeParse(
    await response.json().catch(() => null)
  )
  return Math.ceil(
    Math.max(
      Number.isFinite(header) ? header : 0,
      body.success ? body.data.retry_after : 0
    ) * 1000
  )
}

export const deleteOverdueSummaryMessages = internalAction({
  args: {
    channelId: v.string(),
    messages: v.array(
      v.object({
        _id: v.id("discordOverdueSummaryMessages"),
        messageId: v.string(),
      })
    ),
    attempt: v.number(),
  },
  handler: async (ctx, { channelId, messages, attempt }) => {
    const headers = { Authorization: `Bot ${discordBotToken()}` }
    const deletedIds = []
    const pending = []
    let retryAfterMs = 0

    for (const [index, message] of messages.entries()) {
      let response: Response
      try {
        response = await fetch(
          `${DISCORD_API}/channels/${channelId}/messages/${message.messageId}`,
          { method: "DELETE", headers, signal: AbortSignal.timeout(10_000) }
        )
      } catch (error) {
        console.warn("Discord overdue summary deletion failed", error)
        pending.push(message)
        continue
      }

      if (response.ok || response.status === 404) {
        deletedIds.push(message._id)
      } else if (response.status === 429) {
        // The remaining deletes share this channel's rate limit.
        retryAfterMs = await discordRetryAfterMs(response)
        pending.push(...messages.slice(index))
        break
      } else if (response.status === 408 || response.status >= 500) {
        pending.push(message)
      } else {
        console.warn(
          "Discord rejected overdue summary deletion",
          response.status
        )
      }
    }

    if (deletedIds.length > 0) {
      await ctx.runMutation(
        internal.notifications.due.forgetDeletedOverdueSummaryMessages,
        { ids: deletedIds }
      )
    }
    if (pending.length === 0) return
    const delay = DELETE_RETRY_DELAYS_MS.at(attempt)
    if (delay === undefined) {
      console.warn(
        "Discord overdue summary deletion retries exhausted",
        channelId
      )
      return
    }
    await ctx.scheduler.runAfter(
      Math.max(delay, retryAfterMs),
      internal.notifications.dispatch.deleteOverdueSummaryMessages,
      { channelId, messages: pending, attempt: attempt + 1 }
    )
  },
})

function formatDispatchError(error: Error): string {
  return error.message
}

export const dispatchEvent = internalAction({
  args: { event: notificationEvent },
  handler: async (ctx, args) => {
    const drafts = await ctx.runQuery(
      internal.notifications.model.resolveEventDrafts,
      { event: args.event }
    )
    // Reminders wait in `_fireReminder` instead, so they keep their buttons.
    if (
      args.event.kind !== "taskReminder" &&
      drafts.length > 0 &&
      (await ctx.runMutation(internal.notifications.catchUp.holdIfPaused, {
        event: args.event,
        drafts,
      }))
    ) {
      return null
    }
    let reminderSendError: string | null = null
    let reminderSendSucceeded = false

    for (const draft of drafts) {
      try {
        const response = await sendDraft(draft)
        if (
          args.event.kind === "ownerOverdueSummary" &&
          draft.target.kind === "discordChannel"
        ) {
          await recordOverdueSummary(
            ctx,
            args.event,
            draft.target.channelId,
            response
          )
        }
        if (args.event.kind === "taskReminder") {
          reminderSendSucceeded = true
        }
      } catch (error) {
        console.warn("Notification Discord send failed", error)
        if (args.event.kind === "taskReminder") {
          reminderSendError = formatDispatchError(
            error instanceof Error ? error : new Error("Discord send failed.")
          )
        }
      }
    }

    if (args.event.kind === "taskReminder") {
      const errorMessage =
        reminderSendError ??
        (drafts.length === 0
          ? "No linked Discord account to deliver this reminder."
          : reminderSendSucceeded
            ? null
            : "Discord send failed.")
      await ctx.runMutation(
        internal.notifications.reminders.recordDispatchOutcome,
        {
          reminderId: args.event.reminderId,
          success: reminderSendSucceeded,
          errorMessage,
        }
      )
    }
    return null
  },
})

/**
 * Sends one person or channel everything held for them. Messages are forgotten
 * only once Discord has accepted them; whatever is left is tried again by the
 * next hourly run.
 */
export const sendCatchUp = internalAction({
  args: { targetKey: v.string(), attempt: v.number() },
  returns: v.null(),
  handler: async (ctx, { targetKey, attempt }) => {
    let channelId: string | null = null
    let continued = false

    for (;;) {
      const batch: FunctionReturnType<
        typeof internal.notifications.catchUp.nextBatch
      > = await ctx.runQuery(internal.notifications.catchUp.nextBatch, {
        targetKey,
      })
      if (batch === null) return null
      if (!batch.deliverable) {
        console.warn("Dropping undeliverable Discord catch-up", targetKey)
        await ctx.runMutation(internal.notifications.catchUp.forget, {
          ids: batch.items.map((item) => item.id),
        })
        continue
      }

      const period = batch.pause === null ? null : pausePeriod(batch.pause)
      for (const message of layoutCatchUp(batch.items)) {
        try {
          channelId ??= await resolveChannelId(batch.target)
          await sendDiscordMessage(
            channelId,
            catchUpDraft(batch.target, message.description, {
              period,
              continued,
            })
          )
        } catch (error) {
          console.warn("Discord catch-up send failed", error)
          const retryAfterMs =
            error instanceof DiscordRequestError ? error.retryAfterMs : null
          if (retryAfterMs === null) {
            await ctx.runMutation(
              internal.notifications.catchUp.recordFailure,
              { ids: batch.items.map((item) => item.id) }
            )
          } else if (
            attempt < MAX_CATCH_UP_RATE_LIMIT_RETRIES &&
            retryAfterMs <= MAX_CATCH_UP_RETRY_AFTER_MS
          ) {
            await ctx.scheduler.runAfter(
              retryAfterMs,
              internal.notifications.dispatch.sendCatchUp,
              { targetKey, attempt: attempt + 1 }
            )
          }
          return null
        }
        await ctx.runMutation(internal.notifications.catchUp.forget, {
          ids: message.items.map((item) => item.id),
        })
        continued = true
      }
    }
  },
})
