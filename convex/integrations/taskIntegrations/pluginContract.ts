import type { Id } from "@/convex/_generated/dataModel"
import type { ActionCtx } from "@/convex/_generated/server"
import type {
  IntegrationServiceId,
  PluginId,
} from "@/convex/integrations/constants"
import type {
  LinkedResourceData,
  LinkedResourceType,
} from "@/convex/integrations/validators"
import type {
  TaskIntegrationId,
  TaskIntegrationOutput,
  TaskIntegrationRunInput,
  TaskIntegrationStatus,
} from "@/convex/integrations/taskIntegrations/validators"
import type { StringConvexEnvName } from "@/convex/envTypes"
import type { TaskNotificationEnricher } from "@/convex/notifications/types"

export interface TaskIntegrationRunResult {
  status: TaskIntegrationStatus
  lastMessage: string | null
  output: TaskIntegrationOutput
}

export type TaskIntegrationRunner = (
  ctx: ActionCtx,
  input: TaskIntegrationRunContext
) => Promise<TaskIntegrationRunResult>

export interface TaskIntegrationRunContext {
  competitionId: Id<"competitions">
  competitionName: string
  integrationRowId: Id<"taskIntegrations">
  runId: string
  integrationId: TaskIntegrationId
  resources: Partial<Record<string, LinkedResourceData>>
  input: TaskIntegrationRunInput
}

interface TaskIntegrationDefinitionBase {
  id: TaskIntegrationId
  label: string
  pluginId: PluginId
  requiredResources: readonly {
    resourceType: LinkedResourceType
    resourceKey: string
  }[]
}

export type TaskIntegrationDefinition = TaskIntegrationDefinitionBase &
  (
    | { kind: "run"; run: TaskIntegrationRunner }
    // Link integrations only point somewhere; their card renders the link.
    | { kind: "link" }
  )

export interface BackendIntegrationPlugin {
  id: PluginId
  service?: IntegrationServiceId
  env?: readonly StringConvexEnvName[]
  enrichTaskNotification?: TaskNotificationEnricher
  taskIntegrationRunners?: Partial<
    Record<TaskIntegrationId, TaskIntegrationRunner>
  >
}
