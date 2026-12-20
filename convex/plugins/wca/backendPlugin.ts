import { preflightConfig } from "@/config/lib/organisation"
import type { BackendIntegrationPlugin } from "@/convex/integrations/taskIntegrations/pluginContract"
import { WCA_ENV_KEYS } from "@/convex/plugins/wca/definition"
import { runPreflight } from "@/convex/plugins/wca/preflight"

export const wcaPlugin = {
  id: "wca",
  service: "wca",
  env: WCA_ENV_KEYS,
  taskIntegrationRunners: preflightConfig
    ? { "wca.preflight": runPreflight }
    : {},
} satisfies BackendIntegrationPlugin
