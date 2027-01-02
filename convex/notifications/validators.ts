import { v, type Infer, type Validator } from "convex/values"
import { taskReviewerRef } from "@/convex/tasks/reviews/validators"
import { commentTargetRef, competitionOrProjectRef } from "@/convex/utils"

export const taskReminderFields = {
  taskId: v.id("tasks"),
  userId: v.id("users"),
  remindAt: v.number(),
  message: v.union(v.string(), v.null()),
  scheduledFunctionId: v.union(v.id("_scheduled_functions"), v.null()),
  sentAt: v.union(v.number(), v.null()),
  cancelledAt: v.union(v.number(), v.null()),
  failedAt: v.union(v.number(), v.null()),
  lastError: v.union(v.string(), v.null()),
}

export const taskNudgeCooldownFields = {
  taskId: v.id("tasks"),
  assigneeId: v.id("users"),
  lastNudgedAt: v.number(),
}

export const discordOverdueSummaryMessageFields = {
  ownerId: v.union(v.id("competitions"), v.id("projects")),
  channelId: v.string(),
  today: v.string(),
  messageId: v.string(),
}

export const notificationTarget = v.union(
  v.object({
    kind: v.literal("user"),
    userId: v.id("users"),
  }),
  v.object({
    kind: v.literal("discordChannel"),
    channelId: v.string(),
  })
)

function notificationActionWithIds<
  TaskId extends Validator<string>,
  ReminderId extends Validator<string>,
>(taskId: TaskId, reminderId: ReminderId) {
  return v.union(
    v.object({ kind: v.literal("claimTask"), taskId }),
    v.object({ kind: v.literal("approveTaskReview"), taskId }),
    v.object({ kind: v.literal("startTask"), taskId }),
    v.object({
      kind: v.literal("snoozeReminder"),
      reminderId,
      preset: v.union(v.literal("1h"), v.literal("tomorrow")),
    })
  )
}

export const notificationAction = notificationActionWithIds(
  v.id("tasks"),
  v.id("taskReminders")
)

export const discordAction = notificationActionWithIds(v.string(), v.string())
export type DiscordAction = Infer<typeof discordAction>

export const notificationEvent = v.union(
  v.object({
    kind: v.literal("taskAssigned"),
    taskId: v.id("tasks"),
    actorId: v.union(v.id("users"), v.null()),
    previousAssigneeIds: v.union(v.array(v.id("users")), v.null()),
    nextAssigneeIds: v.union(v.array(v.id("users")), v.null()),
  }),
  v.object({
    kind: v.literal("taskStatusChanged"),
    taskId: v.id("tasks"),
    actorId: v.union(v.id("users"), v.null()),
    previousStatus: v.string(),
    nextStatus: v.string(),
  }),
  v.object({
    kind: v.literal("taskAwaitingReview"),
    taskId: v.id("tasks"),
    actorId: v.union(v.id("users"), v.null()),
  }),
  v.object({
    kind: v.literal("taskApprovalOverridden"),
    taskId: v.id("tasks"),
    actorId: v.id("users"),
  }),
  v.object({
    kind: v.literal("taskReviewersChanged"),
    taskId: v.id("tasks"),
    actorId: v.union(v.id("users"), v.null()),
    change: v.union(v.literal("added"), v.literal("removed")),
    reviewer: taskReviewerRef,
  }),
  v.object({
    kind: v.literal("assignableTaskReady"),
    taskId: v.id("tasks"),
    actorId: v.union(v.id("users"), v.null()),
  }),
  v.object({
    kind: v.literal("taskUnblocked"),
    taskId: v.id("tasks"),
    actorId: v.union(v.id("users"), v.null()),
  }),
  v.object({
    kind: v.literal("taskDueSoon"),
    taskId: v.id("tasks"),
    dueDate: v.string(),
  }),
  v.object({
    kind: v.literal("taskOverdue"),
    taskId: v.id("tasks"),
    today: v.string(),
  }),
  v.object({
    kind: v.literal("ownerOverdueSummary"),
    owner: competitionOrProjectRef,
    today: v.string(),
    taskIds: v.array(v.id("tasks")),
    totalCount: v.number(),
  }),
  v.object({
    kind: v.literal("taskReminder"),
    reminderId: v.id("taskReminders"),
  }),
  v.object({
    kind: v.literal("taskNudge"),
    taskId: v.id("tasks"),
    actorId: v.id("users"),
    recipientIds: v.array(v.id("users")),
  }),
  v.object({
    kind: v.literal("phaseChanged"),
    object: competitionOrProjectRef,
    actorId: v.union(v.id("users"), v.null()),
    previousPhaseId: v.union(v.id("phases"), v.null()),
    nextPhaseId: v.id("phases"),
  }),
  v.object({
    kind: v.literal("competitionCancelled"),
    competitionId: v.id("competitions"),
    /** False when the WCA has un-cancelled a competition. */
    cancelled: v.boolean(),
  }),
  v.object({
    kind: v.literal("wcaLinkBroken"),
    competitionId: v.id("competitions"),
    /** The linked id the WCA answered 404 for. */
    wcaCompetitionId: v.string(),
    /** The competition it was most likely renamed to, when one stands out. */
    renameCandidate: v.union(
      v.object({ id: v.string(), name: v.string(), url: v.string() }),
      v.null()
    ),
    /** Whether the 404 may only mean the WCA account cannot see it. */
    mayBeHidden: v.boolean(),
  }),
  v.object({
    kind: v.literal("updatePublished"),
    object: competitionOrProjectRef,
    updateId: v.id("objectUpdates"),
    actorId: v.union(v.id("users"), v.null()),
  }),
  v.object({
    kind: v.literal("sponsorSet"),
    competitionId: v.id("competitions"),
    actorId: v.union(v.id("users"), v.null()),
    sponsorName: v.union(v.string(), v.null()),
  }),
  v.object({
    kind: v.literal("sponsorshipAuctionClosed"),
    competitionId: v.id("competitions"),
    /** Null when the auction closed without a winner. */
    sponsorName: v.union(v.string(), v.null()),
  }),
  v.object({
    kind: v.literal("commentAdded"),
    target: commentTargetRef,
    actorId: v.id("users"),
    body: v.string(),
    mentionedUserIds: v.array(v.id("users")),
  })
)

export const notificationAttachmentRequest = v.object({
  filename: v.string(),
  url: v.string(),
})

export const notificationButton = v.union(
  v.object({
    kind: v.literal("url"),
    label: v.string(),
    url: v.string(),
    row: v.optional(v.number()),
  }),
  v.object({
    kind: v.literal("action"),
    label: v.string(),
    action: notificationAction,
    row: v.optional(v.number()),
  })
)

export const notificationEmbedField = v.object({
  name: v.string(),
  value: v.string(),
  inline: v.optional(v.boolean()),
})

export const notificationEmbedAuthor = v.object({
  name: v.string(),
  iconUrl: v.optional(v.string()),
})

export const notificationEmbedFooter = v.object({
  text: v.string(),
  iconUrl: v.optional(v.string()),
})

export const notificationEmbed = v.object({
  title: v.string(),
  description: v.optional(v.string()),
  url: v.optional(v.string()),
  color: v.optional(v.number()),
  fields: v.optional(v.array(notificationEmbedField)),
  author: v.optional(notificationEmbedAuthor),
  footer: v.optional(notificationEmbedFooter),
  timestamp: v.optional(v.string()),
  imageAttachment: v.optional(v.string()),
})

/** A message sent as ordinary text rather than an embed. */
export const notificationPlainText = v.object({
  content: v.string(),
  /** Where the catch-up links if Discord was paused. Not sent otherwise. */
  url: v.string(),
})

export const notificationDraft = v.object({
  target: notificationTarget,
  fallbackText: v.string(),
  embeds: v.array(notificationEmbed),
  buttons: v.array(notificationButton),
  attachments: v.optional(v.array(notificationAttachmentRequest)),
  plainText: v.optional(notificationPlainText),
})

export const resolvedNotificationTarget = v.union(
  v.object({
    kind: v.literal("discordUser"),
    discordUserId: v.string(),
  }),
  v.object({
    kind: v.literal("discordChannel"),
    channelId: v.string(),
  })
)

export const resolvedNotificationDraft = v.object({
  target: resolvedNotificationTarget,
  fallbackText: v.string(),
  embeds: v.array(notificationEmbed),
  buttons: v.array(notificationButton),
  attachments: v.optional(v.array(notificationAttachmentRequest)),
  plainText: v.optional(notificationPlainText),
})

/** A message that was not sent because Discord was paused. */
export const heldDiscordMessageFields = {
  /** Identifies `target` in the index. */
  targetKey: v.string(),
  target: resolvedNotificationTarget,
  label: v.string(),
  subject: v.string(),
  detail: v.string(),
  url: v.string(),
  taskId: v.union(v.id("tasks"), v.null()),
  /** Whether it asks its recipient to do something. */
  needsAttention: v.boolean(),
  occurredAt: v.number(),
  failedAttempts: v.number(),
}

/** A held message with its task as it stands when the catch-up goes out. */
export const catchUpItem = v.object({
  label: v.string(),
  subject: v.string(),
  detail: v.string(),
  url: v.string(),
  needsAttention: v.boolean(),
  occurredAt: v.number(),
  rootName: v.union(v.string(), v.null()),
  dueDate: v.union(v.string(), v.null()),
  /** "open" too when the message is not about a task. */
  taskState: v.union(
    v.literal("open"),
    v.literal("done"),
    v.literal("cancelled"),
    v.literal("deleted")
  ),
})

export type NotificationAttachmentRequest = Infer<
  typeof notificationAttachmentRequest
>
export type NotificationTarget = Infer<typeof notificationTarget>
export type NotificationAction = Infer<typeof notificationAction>
export type NotificationEvent = Infer<typeof notificationEvent>
export type NotificationEmbed = Infer<typeof notificationEmbed>
export type NotificationDraft = Infer<typeof notificationDraft>
export type ResolvedNotificationDraft = Infer<typeof resolvedNotificationDraft>
