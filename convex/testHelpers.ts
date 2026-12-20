import { insertTask } from "@/convex/tasks/model"
import { insertBlocker } from "@/convex/tasks/blockers/loader"
import { api } from "@/convex/_generated/api"
import { requireTaskReadAccess } from "@/convex/tasks/access"
import {
  TaskStatusLoader,
  buildTaskStatusView,
  buildSubtasksWithStatusViews,
} from "@/convex/tasks/status/resolver"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { MutationCtx } from "@/convex/_generated/server"
import { TEAM_NAMES, type TeamName } from "@/convex/permissions/shared"
import { addTeamMember, ensureTeamByName } from "@/convex/teams/model"
import type { TaskKind } from "@/convex/tasks/kind"
import type {
  TaskStatus,
  TaskStatusIntent,
} from "@/convex/tasks/status/resolver"
import type { TaskIntegrationId } from "@/convex/integrations/taskIntegrations/validators"
import { attachConfiguredIntegrationsForTask } from "@/convex/integrations/taskIntegrations/templates"
import { deriveTaskRootContextFromParent } from "@/convex/tasks/hierarchy"
import type { TestConvex } from "convex-test"
import type schema from "@/convex/schema"
import { standardCompetitionTemplate } from "@/convex/templates/registry"

export interface SeedTaskInput {
  name?: string
  parent: Doc<"tasks">["parent"]
  order: string
  kind?: TaskKind
  dueDate?: string | null
  assigneeIds?: Doc<"tasks">["assigneeIds"]
  owner?: Doc<"tasks">["owner"]
  status?: TaskStatus
  integrationIds?: readonly TaskIntegrationId[]
  templateKey?: string
}

export async function ensureVolunteerMembership(
  ctx: MutationCtx,
  userId: Id<"users">
): Promise<void> {
  const teamId = await ensureTeamByName(ctx, TEAM_NAMES.VOLUNTEER)
  await addTeamMember(ctx, teamId, userId)
}

export async function addUserToTeam(
  ctx: MutationCtx,
  userId: Id<"users">,
  teamName: TeamName
): Promise<void> {
  const teamId = await ensureTeamByName(ctx, teamName)
  await addTeamMember(ctx, teamId, userId)
}

export async function insertTestUser(
  ctx: MutationCtx,
  name = "Test User"
): Promise<Id<"users">> {
  return await ctx.db.insert("users", { name })
}

export async function seedVolunteerTestUser(
  ctx: MutationCtx,
  name = "Test User"
): Promise<Id<"users">> {
  const userId = await insertTestUser(ctx, name)
  await ensureVolunteerMembership(ctx, userId)
  return userId
}

export async function withVolunteerTestClient(t: TestConvex<typeof schema>) {
  const userId = await t.run(async (ctx) => seedVolunteerTestUser(ctx))
  return {
    client: t.withIdentity({ subject: userId }),
    userId,
  }
}

export async function insertBlankCompetition(
  ctx: MutationCtx
): Promise<Id<"competitions">> {
  return await ctx.db.insert("competitions", {
    name: "Spring Open",
    description: null,
    people: {
      compLead: null,
      leadDelegate: null,
      organisers: [],
    },
    compDates: { from: null, to: null },
    phaseId: null,
  })
}

export async function seedDirectorUser(ctx: MutationCtx): Promise<Id<"users">> {
  const userId = await ctx.db.insert("users", {})
  const teamId = await ensureTeamByName(ctx, TEAM_NAMES.DIRECTORS)
  await addTeamMember(ctx, teamId, userId)
  return userId
}

export async function insertCompetitionPhase(
  ctx: MutationCtx,
  competitionId: Id<"competitions">,
  name: string,
  sortKey: string,
  color: Doc<"phases">["color"] = "gray",
  templateKey?: string
): Promise<Id<"phases">> {
  return await ctx.db.insert("phases", {
    name,
    owner: { type: "competitions", id: competitionId },
    sortKey,
    color,
    templateKey,
  })
}

export async function insertBlankProject(
  ctx: MutationCtx,
  scope: Doc<"projects">["scope"] = { type: "global" }
): Promise<Id<"projects">> {
  return await ctx.db.insert("projects", {
    name: "Sample Project",
    description: null,
    scope,
    leadUserId: null,
    phaseId: null,
    status: "planning",
  })
}

export async function insertProjectPhase(
  ctx: MutationCtx,
  projectId: Id<"projects">,
  name: string,
  sortKey: string,
  color: Doc<"phases">["color"] = "gray"
): Promise<Id<"phases">> {
  return await ctx.db.insert("phases", {
    name,
    owner: { type: "projects", id: projectId },
    sortKey,
    color,
  })
}

export async function linkOwnerDiscordChannel(
  ctx: MutationCtx,
  taskId: Id<"tasks">
): Promise<void> {
  const task = await ctx.db.get("tasks", taskId)
  if (task === null) throw new Error("Task not found")
  await ctx.db.insert("objectLinkedResources", {
    object: task.root,
    resourceType: "discordChannel",
    resourceKey: "default",
    data: {
      resourceType: "discordChannel",
      channelId: "comp-channel-1",
      channelName: "spring-open",
      guildId: "guild-1",
    },
  })
}

export async function insertSeedTask(
  ctx: MutationCtx,
  seed: SeedTaskInput
): Promise<Id<"tasks">> {
  const status = seed.status ?? "backlog"
  const statusIntent: TaskStatusIntent = { type: "manual", status }

  const taskId = await insertTask(
    ctx,
    {
      name: seed.name ?? `Task ${seed.order}`,
      description: null,
      parent: seed.parent,
      ...(await deriveTaskRootContextFromParent(ctx, seed.parent)),
      order: seed.order,
      assigneeIds: seed.assigneeIds ?? null,
      owner: seed.owner ?? null,
      dueDate: seed.dueDate ?? null,
      kind: seed.kind ?? "standard",
      status,
      statusIntent,
      templateKey: seed.templateKey,
    },
    null
  )
  await attachConfiguredIntegrationsForTask(ctx, taskId, {
    integrationIds: seed.integrationIds,
  })
  return taskId
}

export async function seedTaskPhaseId(ctx: MutationCtx, taskId: Id<"tasks">) {
  const task = await ctx.db.get("tasks", taskId)
  if (!task) throw new Error("Missing test task")
  return task.rootPhase.id
}

export async function insertSeedBlocker(
  ctx: MutationCtx,
  {
    blockedTaskId,
    blockingTaskId,
  }: Pick<Doc<"taskBlockers">, "blockedTaskId" | "blockingTaskId">
) {
  const [blockedPhaseId, blockingPhaseId] = await Promise.all([
    seedTaskPhaseId(ctx, blockedTaskId),
    seedTaskPhaseId(ctx, blockingTaskId),
  ])
  return insertBlocker(
    ctx,
    { taskId: blockedTaskId, phaseId: blockedPhaseId },
    { taskId: blockingTaskId, phaseId: blockingPhaseId }
  )
}

export async function seedPhaseTask(
  ctx: MutationCtx,
  seed: Omit<SeedTaskInput, "parent">
) {
  const phaseId = await insertCompetitionPhase(
    ctx,
    await insertBlankCompetition(ctx),
    "Setup",
    "a"
  )
  return await insertSeedTask(ctx, {
    ...seed,
    parent: { type: "phases", id: phaseId },
  })
}

export const TEMPLATE_PHASES = standardCompetitionTemplate.phases.map(
  (phase, index) => ({
    key: phase.key,
    name: phase.name,
    sortKey: `a${String(index)}`,
  })
)

export type TemplatePhaseKey = (typeof TEMPLATE_PHASES)[number]["key"]

export async function seedTemplateCompetition(
  t: TestConvex<typeof schema>,
  options: {
    startingPhase?: TemplatePhaseKey
    omit?: readonly TemplatePhaseKey[]
    wcaCompetitionId?: string
  } = {}
): Promise<{ competitionId: Id<"competitions"> }> {
  return await t.run(async (ctx) => {
    const competitionId = await insertBlankCompetition(ctx)
    if (options.wcaCompetitionId !== undefined) {
      await ctx.db.patch("competitions", competitionId, {
        wcaCompetitionId: options.wcaCompetitionId,
      })
    }

    const phaseIdByKey = new Map<string, Id<"phases">>()
    for (const phase of TEMPLATE_PHASES) {
      if (options.omit?.includes(phase.key) === true) continue
      phaseIdByKey.set(
        phase.key,
        await insertCompetitionPhase(
          ctx,
          competitionId,
          phase.name,
          phase.sortKey,
          "gray",
          phase.key
        )
      )
    }

    if (options.startingPhase !== undefined) {
      await ctx.db.patch("competitions", competitionId, {
        phaseId: phaseIdByKey.get(options.startingPhase) ?? null,
      })
    }

    return { competitionId }
  })
}

export async function phasesForCompetition(
  t: TestConvex<typeof schema>,
  competitionId: Id<"competitions">
): Promise<Doc<"phases">[]> {
  return await t.run(async (ctx) =>
    ctx.db
      .query("phases")
      .withIndex("by_owner_type_and_owner_id_and_sortKey", (q) =>
        q.eq("owner.type", "competitions").eq("owner.id", competitionId)
      )
      .collect()
  )
}

export async function seedPhaseTasks(
  t: TestConvex<typeof schema>,
  competitionId: Id<"competitions">,
  phaseKey: TemplatePhaseKey,
  statuses: readonly TaskStatus[]
): Promise<Id<"tasks">[]> {
  const phases = await phasesForCompetition(t, competitionId)
  const phase = phases.find((candidate) => candidate.templateKey === phaseKey)
  if (phase === undefined) throw new Error(`No ${phaseKey} phase seeded`)

  return await t.run(async (ctx) => {
    const ids: Id<"tasks">[] = []
    for (const [index, status] of statuses.entries()) {
      ids.push(
        await insertSeedTask(ctx, {
          parent: { type: "phases", id: phase._id },
          order: `a${String(index)}`,
          status,
        })
      )
    }
    return ids
  })
}

export async function seedTaskPerPhase(
  t: TestConvex<typeof schema>,
  competitionId: Id<"competitions">
): Promise<void> {
  const phases = await phasesForCompetition(t, competitionId)
  await t.run(async (ctx) => {
    for (const [index, phase] of phases.entries()) {
      await insertSeedTask(ctx, {
        parent: { type: "phases", id: phase._id },
        order: `a${String(index)}`,
      })
    }
  })
}

type TestClient = ReturnType<TestConvex<typeof schema>["withIdentity"]>

export async function readTaskTreeStatus(client: TestClient, id: Id<"tasks">) {
  return client.run(async (ctx) => {
    const { task } = await requireTaskReadAccess(ctx, id)
    const loader = new TaskStatusLoader(ctx)
    const [parentStatusView, subtasks] = await Promise.all([
      buildTaskStatusView(loader, task),
      buildSubtasksWithStatusViews(loader, task),
    ])
    return { parentStatusView, subtasks }
  })
}

export async function readStandardSubtasks(
  client: TestClient,
  id: Id<"tasks">,
  today: string
) {
  const { children } = await client.query(api.tasks.queries.getRelatedWork, {
    id,
    today,
  })
  if (children.kind !== "standard") throw new Error("Expected standard task")
  return children.view
}
