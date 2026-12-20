import type { api } from "@/convex/_generated/api"
import type { FunctionReturnType } from "convex/server"
import { TASK_INTEGRATION_CARDS } from "@/plugins/integrations/registry"

export function TaskIntegrationsSection({
  integrations,
}: {
  integrations:
    | FunctionReturnType<
        typeof api.integrations.taskIntegrations.queries.listForTask
      >
    | undefined
}) {
  if (integrations === undefined || integrations.length === 0) {
    return null
  }

  return (
    <>
      {integrations.map((row) => {
        const Card = TASK_INTEGRATION_CARDS.get(row.integrationId)
        if (Card === undefined) {
          return null
        }
        return <Card key={row._id} row={row} />
      })}
    </>
  )
}
