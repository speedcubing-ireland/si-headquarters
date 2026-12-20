import type { Doc } from "@/convex/_generated/dataModel"
import type { MutationCtx } from "@/convex/_generated/server"

export interface ObjectResourceRemovalPlugin {
  id: string
  removeObjectResource: (
    ctx: MutationCtx,
    resource: Doc<"objectLinkedResources">
  ) => Promise<boolean>
}
