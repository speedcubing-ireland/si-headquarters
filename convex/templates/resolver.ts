import { tasksByRoot } from "@/convex/tasks/readIndex"
import { insertBlocker } from "@/convex/tasks/blockers/loader"
import { cachedReader } from "@/convex/utils"
import { insertTaskReviewers } from "@/convex/tasks/reviews/reviewState"
import { insertTask } from "@/convex/tasks/model"
import { ConvexError } from "convex/values"
import { generateNKeysBetween } from "fractional-indexing"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { MutationCtx } from "@/convex/_generated/server"
import { addIsoDays } from "@/convex/competitions/dates"
import { getTeamByName } from "@/convex/teams/model"
import { upsertObjectLinkedResource } from "@/convex/integrations/objectResourcesModel"
import { attachConfiguredIntegrationsForTask } from "@/convex/integrations/taskIntegrations/templates"
import {
  ensureDefaultTaskLabels,
  insertTaskLabels,
} from "@/convex/tasks/labels/model"
import { activatePhaseBacklogTasks } from "@/convex/tasks/status/recompute"
import { listPhasesForOwner } from "@/convex/phases/model"
import {
  getTemplateOrThrow,
  type CompetitionTemplateDefinition,
  type CompetitionTemplateTaskSpec,
} from "@/convex/templates/registry"
import type {
  TemplateVariables,
  TemplateVariableValue,
} from "@/convex/templates/validators"

type TaskAssigneesInput = CompetitionTemplateTaskSpec["assignees"]
type ParticipantInput = NonNullable<CompetitionTemplateTaskSpec["owner"]>

type TemplateCompetitionInput = Pick<
  Doc<"competitions">,
  "name" | "description" | "compDates" | "people"
>

async function getExistingCompetitionTemplateBlockReason(
  ctx: MutationCtx,
  competitionId: Id<"competitions">
): Promise<string | null> {
  const phases = await listPhasesForOwner(ctx, {
    type: "competitions",
    id: competitionId,
  })
  if (phases.length > 0) {
    return "Remove all phases before applying a template."
  }

  const tasks = await tasksByRoot(ctx, {
    type: "competitions",
    id: competitionId,
  }).take(1)
  if (tasks.length > 0) {
    return "Remove all tasks before applying a template."
  }

  return null
}

function userFacingError(message: string): never {
  throw new ConvexError({ code: "BAD_REQUEST", message })
}

function isMissing(value: TemplateVariableValue | undefined): boolean {
  return (
    value === undefined ||
    value === null ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  )
}

function normalizeVariables(
  template: CompetitionTemplateDefinition,
  input: TemplateVariables
): TemplateVariables {
  const definitions = template.variables ?? []
  const normalized: TemplateVariables = { ...input }

  for (const variable of definitions) {
    if (!(variable.key in input) && variable.defaultValue !== undefined) {
      normalized[variable.key] = variable.defaultValue
    }

    const value = normalized[variable.key]
    if (variable.required === true && isMissing(value)) {
      userFacingError(`${variable.label} is required.`)
    }
    if (isMissing(value)) continue

    const type = Array.isArray(value) ? "array" : typeof value
    const expected =
      variable.type === "number"
        ? "number"
        : variable.type === "boolean"
          ? "boolean"
          : variable.type === "users"
            ? "array"
            : "string"
    if (type !== expected) {
      userFacingError(`${variable.label} has the wrong value type.`)
    }
  }

  return normalized
}

function resolveRelativeDate(
  competition: TemplateCompetitionInput,
  variables: TemplateVariables,
  spec: CompetitionTemplateTaskSpec["dueDate"]
): string | null {
  if (spec === undefined || spec === null) return null

  let anchor: TemplateVariableValue | undefined
  if (spec.anchor.type === "competitionStart")
    anchor = competition.compDates.from
  if (spec.anchor.type === "competitionEnd") {
    anchor = competition.compDates.to ?? competition.compDates.from
  }
  if (spec.anchor.type === "variable") anchor = variables[spec.anchor.key]

  if (typeof anchor !== "string" || anchor.length === 0) return null
  return addIsoDays(anchor, spec.offsetDays ?? 0)
}

function createTemplatePeople(
  ctx: MutationCtx,
  { people }: TemplateCompetitionInput,
  variables: TemplateVariables
) {
  const getTeam = cachedReader((name: string) => getTeamByName(ctx, name))
  const getUser = cachedReader((id: Id<"users">) => ctx.db.get("users", id))

  async function resolveUser(
    value: TemplateVariableValue | undefined,
    label: string
  ) {
    if (typeof value !== "string" || !value) return null
    const id = ctx.db.normalizeId("users", value)
    if (id === null || !(await getUser(id)))
      userFacingError(`${label} references a user that no longer exists.`)
    return id
  }

  async function participant(
    input: ParticipantInput
  ): Promise<Doc<"tasks">["owner"]> {
    if (input.type === "teamName") {
      const team = await getTeam(input.teamName)
      if (!team)
        userFacingError(
          `Team "${input.teamName}" must exist before using this template.`
        )
      return { type: "teams", id: team._id }
    }
    const id =
      input.type === "competitionRole"
        ? await resolveUser(people[input.role], input.role)
        : await resolveUser(variables[input.key], input.key)
    return id !== null ? { type: "users", id } : null
  }

  async function owner(
    input: CompetitionTemplateTaskSpec["owner"]
  ): Promise<Doc<"tasks">["owner"]> {
    if (!input) return null
    if (input.type === "variable") {
      const value = variables[input.key]
      if (typeof value !== "string" || !value) return null
      const team = await getTeam(value)
      if (team) return { type: "teams", id: team._id }
    }
    return participant(input)
  }

  async function assignees(
    input: TaskAssigneesInput
  ): Promise<Doc<"tasks">["assigneeIds"]> {
    if (input === null || input === undefined) return null
    if (input === "assignable") return input
    if (input.type === "competitionOrganisers") return people.organisers
    if (input.type === "competitionRole") {
      const id = await resolveUser(people[input.role], input.role)
      return id !== null ? [id] : null
    }
    const value = variables[input.key]
    const ids = await Promise.all(
      (Array.isArray(value) ? value : [value]).map((entry) =>
        resolveUser(entry, input.key)
      )
    )
    return ids.filter((id) => id !== null)
  }

  return { owner, assignees, reviewer: participant }
}

interface InsertedTask {
  taskId: Id<"tasks">
  phaseId: Id<"phases">
  blockedBy: readonly string[]
}

interface TemplateTaskContext {
  people: ReturnType<typeof createTemplatePeople>
  competition: TemplateCompetitionInput
  competitionId: Id<"competitions">
  phaseId: Id<"phases">
  variables: TemplateVariables
  labelIdsByCode: Awaited<ReturnType<typeof ensureDefaultTaskLabels>>
  tasksByKey: Map<string, InsertedTask>
}

async function insertTaskTree(
  ctx: MutationCtx,
  context: TemplateTaskContext,
  parent: Doc<"tasks">["parent"],
  tasks: readonly CompetitionTemplateTaskSpec[]
) {
  const {
    competition,
    people,
    competitionId,
    phaseId,
    variables,
    labelIdsByCode,
    tasksByKey,
  } = context
  const orderKeys = generateNKeysBetween(null, null, tasks.length)
  for (const [index, task] of tasks.entries()) {
    if (tasksByKey.has(task.key))
      userFacingError(`Duplicate template task key "${task.key}".`)
    const status = task.status ?? "backlog"
    const [assigneeIds, owner, reviewers] = await Promise.all([
      people.assignees(task.assignees),
      people.owner(task.owner),
      Promise.all((task.reviewers ?? []).map(people.reviewer)),
    ])
    const taskId = await insertTask(
      ctx,
      {
        name: task.name,
        description: task.description ?? null,
        parent,
        root: { type: "competitions", id: competitionId },
        rootPhase: { type: "phases", id: phaseId },
        order: orderKeys[index],
        assigneeIds,
        owner,
        dueDate: resolveRelativeDate(competition, variables, task.dueDate),
        kind: task.kind ?? "standard",
        status,
        statusIntent: { type: "manual", status },
        templateKey: task.key,
      },
      null
    )
    tasksByKey.set(task.key, {
      taskId,
      phaseId,
      blockedBy: task.blockedBy ?? [],
    })

    const labels = new Set(
      (task.labels ?? []).map((code) => {
        const labelId = labelIdsByCode.get(code)
        if (labelId === undefined)
          throw new Error(`Unknown template label: ${code}`)
        return labelId
      })
    )
    await insertTaskLabels(ctx, taskId, phaseId, labels)

    await insertTaskReviewers(
      ctx,
      taskId,
      phaseId,
      reviewers.filter((reviewer) => reviewer !== null)
    )

    await attachConfiguredIntegrationsForTask(ctx, taskId, {
      integrationIds: task.integrationIds,
    })

    if (task.subtasks && task.subtasks.length > 0) {
      await insertTaskTree(
        ctx,
        context,
        { type: "tasks", id: taskId },
        task.subtasks
      )
    }
  }
}

async function upsertTemplateLinkedResource(
  ctx: MutationCtx,
  competitionId: Id<"competitions">,
  resource: NonNullable<
    CompetitionTemplateDefinition["linkedResources"]
  >[number]
) {
  await upsertObjectLinkedResource(ctx, {
    object: { type: "competitions" as const, id: competitionId },
    resourceType: resource.resourceType,
    resourceKey: resource.resourceKey,
    data: resource.data,
  })
}

async function applyCompetitionTemplateStructure(
  ctx: MutationCtx,
  args: {
    templateKey: string
    variables: TemplateVariables
    competitionId: Id<"competitions">
    competition: TemplateCompetitionInput
  }
): Promise<Id<"competitions">> {
  const template = getTemplateOrThrow(args.templateKey)
  const variables = normalizeVariables(template, args.variables)
  const phaseKeys = new Set(template.phases.map((phase) => phase.key))
  if (
    template.initialPhaseKey !== undefined &&
    !phaseKeys.has(template.initialPhaseKey)
  ) {
    userFacingError("Initial phase key does not match a template phase.")
  }

  const people = createTemplatePeople(ctx, args.competition, variables)
  const labelIdsByCode = await ensureDefaultTaskLabels(ctx)

  const { competitionId } = args
  const phaseIdsByKey = new Map<string, Id<"phases">>()
  const tasksByKey = new Map<string, InsertedTask>()
  const phaseOrderKeys = generateNKeysBetween(
    null,
    null,
    template.phases.length
  )

  for (const [index, phase] of template.phases.entries()) {
    const phaseId = await ctx.db.insert("phases", {
      name: phase.name,
      owner: { type: "competitions", id: competitionId },
      sortKey: phaseOrderKeys[index],
      color: phase.color,
      templateKey: phase.key,
    })
    phaseIdsByKey.set(phase.key, phaseId)
    await insertTaskTree(
      ctx,
      {
        competition: args.competition,
        people,
        competitionId,
        phaseId,
        labelIdsByCode,
        tasksByKey,
        variables,
      },
      { type: "phases", id: phaseId },
      phase.tasks ?? []
    )
  }

  for (const blocked of tasksByKey.values()) {
    for (const key of blocked.blockedBy) {
      const blocking = tasksByKey.get(key)
      if (!blocking) userFacingError(`Unknown blocking task key "${key}".`)
      await insertBlocker(ctx, blocked, blocking)
    }
  }

  for (const resource of template.linkedResources ?? []) {
    await upsertTemplateLinkedResource(ctx, competitionId, resource)
  }

  const initialPhaseId =
    template.initialPhaseKey === undefined
      ? null
      : (phaseIdsByKey.get(template.initialPhaseKey) ?? null)
  if (initialPhaseId !== null) {
    await ctx.db.patch("competitions", competitionId, {
      phaseId: initialPhaseId,
    })
    await activatePhaseBacklogTasks(ctx, [initialPhaseId])
  }

  return competitionId
}

export async function applyCompetitionTemplate(
  ctx: MutationCtx,
  args: {
    templateKey: string
    variables: TemplateVariables
    competitionId?: Id<"competitions">
    competition?: TemplateCompetitionInput
  }
): Promise<Id<"competitions">> {
  let competitionId: Id<"competitions">
  let competition: TemplateCompetitionInput

  if (args.competitionId !== undefined) {
    const existing = await ctx.db.get("competitions", args.competitionId)
    if (existing === null) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Competition not found.",
      })
    }

    const blockReason = await getExistingCompetitionTemplateBlockReason(
      ctx,
      args.competitionId
    )
    if (blockReason !== null) {
      userFacingError(blockReason)
    }

    competitionId = args.competitionId
    competition = {
      name: existing.name,
      description: existing.description,
      compDates: existing.compDates,
      people: existing.people,
    }
  } else {
    if (args.competition === undefined) {
      userFacingError("Competition details are required.")
    }
    competition = args.competition
    competitionId = await ctx.db.insert("competitions", {
      name: competition.name,
      description: competition.description,
      people: competition.people,
      compDates: competition.compDates,
      phaseId: null,
    })
  }

  return await applyCompetitionTemplateStructure(ctx, {
    templateKey: args.templateKey,
    variables: args.variables,
    competitionId,
    competition,
  })
}
