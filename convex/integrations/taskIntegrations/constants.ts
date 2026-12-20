import type { CanvaSettingsPresetKey } from "@/convex/settings/validators"
import {
  DEFAULT_RESOURCE_KEYS,
  type LinkedResourceTypeId,
  type PluginId,
} from "@/convex/integrations/constants"

export const TASK_INTEGRATION_IDS = [
  "sheet.transfer-schedule-to-wca",
  "canva.certificates",
  "canva.lanyards",
  "wca.achievements-badges",
  "wca.preflight",
] as const

/**
 * How a task integration is used: `run` integrations do work through their
 * plugin's runner, `link` integrations only point somewhere and have no runner.
 */
export const TASK_INTEGRATION_KINDS = ["run", "link"] as const
export type TaskIntegrationKind = (typeof TASK_INTEGRATION_KINDS)[number]

export const TASK_INTEGRATION_STATUSES = [
  "idle",
  "running",
  "awaiting_manual_share",
  "awaiting_manual_events_confirmation",
  "completed",
  "error",
] as const

export const MANUAL_TASK_INTEGRATION_STATUSES = [
  "awaiting_manual_share",
  "awaiting_manual_events_confirmation",
] as const satisfies readonly TaskIntegrationStatusId[]

export type TaskIntegrationStatusId = (typeof TASK_INTEGRATION_STATUSES)[number]
export type TaskIntegrationIdFromDefinitions =
  (typeof TASK_INTEGRATION_IDS)[number]

interface TaskIntegrationCatalogEntry {
  label: string
  pluginId: PluginId
  kind: TaskIntegrationKind
  requiredResources: readonly {
    resourceType: LinkedResourceTypeId
    resourceKey: string
  }[]
  canva?: {
    /** Which template + output folder pair in Admin → Settings it uses. */
    settingsKey: CanvaSettingsPresetKey
    naming: { outputSuffix: string }
  }
}

export const TASK_INTEGRATION_DEFINITIONS = {
  "sheet.transfer-schedule-to-wca": {
    label: "Transfer schedule to WCA",
    pluginId: "sheets",
    kind: "run",
    requiredResources: [
      {
        resourceType: "googleSheet",
        resourceKey: DEFAULT_RESOURCE_KEYS.googleSheet,
      },
      {
        resourceType: "wcaCompetition",
        resourceKey: DEFAULT_RESOURCE_KEYS.wcaCompetition,
      },
    ],
  },
  "canva.certificates": {
    label: "Certificate designs",
    pluginId: "canva",
    kind: "run",
    requiredResources: [],
    canva: {
      settingsKey: "certificates",
      naming: { outputSuffix: "Certificates" },
    },
  },
  "canva.lanyards": {
    label: "Lanyard designs",
    pluginId: "canva",
    kind: "run",
    requiredResources: [],
    canva: {
      settingsKey: "lanyards",
      naming: { outputSuffix: "Lanyards" },
    },
  },
  "wca.preflight": {
    label: "WCA preflight checks",
    pluginId: "wca",
    kind: "run",
    requiredResources: [
      {
        resourceType: "wcaCompetition",
        resourceKey: DEFAULT_RESOURCE_KEYS.wcaCompetition,
      },
    ],
  },
  "wca.achievements-badges": {
    label: "SI Achievements badges",
    pluginId: "wca",
    kind: "link",
    requiredResources: [],
  },
} as const satisfies Record<
  TaskIntegrationIdFromDefinitions,
  TaskIntegrationCatalogEntry
>
