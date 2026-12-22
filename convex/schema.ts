import { defineSchema, defineTable } from "convex/server"
import { authTables } from "@convex-dev/auth/server"
import { v } from "convex/values"
import { competitionsCoreFields } from "@/convex/competitions/validators"
import {
  projectMemberFields,
  projectsFields,
} from "@/convex/projects/validators"
import { competitionWeekendSlotFields } from "@/convex/competitions/weekendSlots/validators"
import { competitionOrganiserInvitesTable } from "@/convex/competitions/invites/validators"
import { impersonationSessionsTable } from "@/convex/impersonation/validators"
import { subscriptionsFields } from "@/convex/subscriptions/validators"
import { usersFields } from "@/convex/users/validators"
import {
  phasesFields,
  wcaPhaseMappingsFields,
} from "@/convex/phases/validators"
import {
  teamDiscordChannelFields,
  teamMembershipFields,
  teamsFields,
} from "@/convex/teams/validators"
import { tasksFields } from "@/convex/tasks/validators"
import {
  taskLabelAssignments,
  taskLabelsFields,
} from "@/convex/tasks/labels/validators"
import {
  taskReviewerFields,
  taskReviewOverrideFields,
} from "@/convex/tasks/reviews/validators"
import { taskBlockersFields } from "@/convex/tasks/blockers/validators"
import { savedViewFields } from "@/convex/views/validators"
import { taskWorkbenchData } from "@/convex/workbenches/validators"
import { pluginTables } from "@/convex/plugins/registry"
import {
  discordOverdueSummaryMessageFields,
  heldDiscordMessageFields,
  taskNudgeCooldownFields,
  taskReminderFields,
} from "@/convex/notifications/validators"
import { objectUpdatesFields } from "@/convex/updates/validators"
import { appSettingsTable } from "@/convex/settings/validators"

const schema = defineSchema(
  {
    ...authTables,
    authSessions: defineTable({
      userId: v.id("users"),
      expirationTime: v.number(),
      impersonationSessionId: v.optional(v.id("impersonationSessions")),
      impersonatedByUserId: v.optional(v.id("users")),
      impersonationExpiresAt: v.optional(v.number()),
    }).index("userId", ["userId"]),
    users: defineTable(usersFields)
      .index("email", ["email"])
      .index("phone", ["phone"])
      .index("by_discordUserId", ["discordUserId"])
      .index("by_wcaUserId", ["wcaUserId"])
      .searchIndex("search_name", { searchField: "name" }),
    teams: defineTable(teamsFields).index("by_name", ["name"]),
    teamMemberships: defineTable(teamMembershipFields)
      .index("by_userId", ["userId"])
      .index("by_teamId_and_userId", ["teamId", "userId"]),
    teamDiscordChannels: defineTable(teamDiscordChannelFields).index(
      "by_teamId",
      ["teamId"]
    ),
    competitions: defineTable(competitionsCoreFields).index(
      "by_wcaCompetitionId",
      ["wcaCompetitionId"]
    ),
    competitionOrganiserInvites: competitionOrganiserInvitesTable,
    projects: defineTable(projectsFields)
      .index("by_scope_type_and_scope_id", ["scope.type", "scope.id"])
      .index("by_leadUserId", ["leadUserId"]),
    projectMembers: defineTable(projectMemberFields)
      .index("by_projectId_and_member_type_and_member_id", [
        "projectId",
        "member.type",
        "member.id",
      ])
      .index("by_member_type_and_member_id", ["member.type", "member.id"]),
    competitionWeekendSlots: defineTable(competitionWeekendSlotFields).index(
      "by_year_and_weekendStart",
      ["year", "weekendStart"]
    ),
    objectUpdates: defineTable(objectUpdatesFields).index(
      "by_object_type_and_object_id",
      ["object.type", "object.id"]
    ),
    subscriptions: defineTable(subscriptionsFields)
      .index("by_userId_and_object_type_and_object_id", [
        "userId",
        "object.type",
        "object.id",
      ])
      .index("by_object_type_and_object_id_and_userId", [
        "object.type",
        "object.id",
        "userId",
      ]),
    phases: defineTable(phasesFields)
      .index("by_owner_type_and_owner_id_and_sortKey", [
        "owner.type",
        "owner.id",
        "sortKey",
      ])
      .searchIndex("search_name", { searchField: "name" }),
    wcaPhaseMappings: defineTable(wcaPhaseMappingsFields).index("by_key", [
      "key",
    ]),
    taskAssignees: defineTable({
      taskId: v.id("tasks"),
      userId: v.id("users"),
      phaseId: v.id("phases"),
    })
      .index("by_userId", ["userId"])
      .index("by_taskId", ["taskId"]),
    taskWorkbenchData,
    tasks: defineTable(tasksFields)
      .index("by_templateKey_and_root_type", ["templateKey", "root.type"])
      .index("by_parent_type_and_parent_id_and_order", [
        "parent.type",
        "parent.id",
        "order",
      ])
      // oxlint-disable-next-line @convex-dev/no-duplicate-indexes -- Root-level reads retain creation order across template keys.
      .index("by_root_type_and_root_id", ["root.type", "root.id"])
      .index("by_root_type_and_root_id_and_templateKey", [
        "root.type",
        "root.id",
        "templateKey",
      ])
      .index("by_rootPhase_id_and_status_and_statusIntent_status_and_dueDate", [
        "rootPhase.id",
        "status",
        "statusIntent.status",
        "dueDate",
      ])
      .index("by_owner_type_and_owner_id", ["owner.type", "owner.id"])
      .index("by_dueDate", ["dueDate"])
      .searchIndex("search_name", { searchField: "name" }),
    taskLabels: defineTable(taskLabelsFields).index("by_code", ["code"]),
    taskLabelAssignments: defineTable(taskLabelAssignments)
      .index("by_phaseId", ["phaseId"])
      .index("by_taskId_and_labelId", ["taskId", "labelId"])
      .index("by_labelId_and_taskId", ["labelId", "taskId"]),
    taskReviewers: defineTable(taskReviewerFields)
      .index("by_phaseId", ["phaseId"])
      .index("by_taskId", ["taskId"])
      .index("by_reviewer_type_and_reviewer_id_and_taskId", [
        "reviewer.type",
        "reviewer.id",
        "taskId",
      ]),
    taskReviewOverrides: defineTable(taskReviewOverrideFields)
      .index("by_phaseId", ["phaseId"])
      .index("by_taskId", ["taskId"]),
    taskBlockers: defineTable(taskBlockersFields)
      .index("by_blockedPhaseId", ["blockedPhaseId"])
      .index("by_blockingPhaseId", ["blockingPhaseId"])
      .index("by_blockedTaskId_and_blockingTaskId", [
        "blockedTaskId",
        "blockingTaskId",
      ])
      .index("by_blockingTaskId_and_blockedTaskId", [
        "blockingTaskId",
        "blockedTaskId",
      ]),
    taskReminders: defineTable(taskReminderFields).index(
      "by_taskId_and_userId_and_cancelledAt_and_sentAt_and_remindAt",
      ["taskId", "userId", "cancelledAt", "sentAt", "remindAt"]
    ),
    taskNudgeCooldowns: defineTable(taskNudgeCooldownFields).index(
      "by_taskId_and_assigneeId",
      ["taskId", "assigneeId"]
    ),
    notificationDueScanStates: defineTable({
      key: v.string(),
      lastRunDate: v.string(),
    }).index("by_key", ["key"]),
    discordOverdueSummaryMessages: defineTable(
      discordOverdueSummaryMessageFields
    ).index("by_ownerId_and_channelId_and_today", [
      "ownerId",
      "channelId",
      "today",
    ]),
    heldDiscordMessages: defineTable(heldDiscordMessageFields).index(
      "by_targetKey",
      ["targetKey"]
    ),
    savedViews: defineTable(savedViewFields)
      .index("by_owner_entity_page", ["ownerId", "entity", "pageId"])
      .index("by_visibility_entity_page", ["visibility", "entity", "pageId"]),
    impersonationSessions: impersonationSessionsTable,
    appSettings: appSettingsTable,
    ...pluginTables,
  },
  {
    schemaValidation: true,
  }
)

export default schema
