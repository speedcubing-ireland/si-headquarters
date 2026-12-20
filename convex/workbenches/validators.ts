import { defineTable } from "convex/server"
import { v, type Infer } from "convex/values"
import { literalUnion } from "@/convex/utils"

export const WORKBENCH_IDS = ["certificates"] as const
export const workbenchId = literalUnion(WORKBENCH_IDS)
export type WorkbenchId = Infer<typeof workbenchId>
export const workbenchAttachmentIds = v.object({
  certificates: v.optional(v.string()),
})

const purchaseEvidence = v.object({
  groupId: v.string(),
  supplier: v.string(),
  reference: v.nullable(v.string()),
  recorded: v.object({ at: v.number(), by: v.id("users") }),
})

// Workbench-specific facts follow the source task through its deletion lifecycle.
export const taskWorkbenchData = defineTable({
  taskId: v.id("tasks"),
  competitionId: v.id("competitions"),
  batchProjectId: v.nullable(v.id("projects")),
  batchTaskId: v.nullable(v.id("tasks")),
  batchAttachmentId: v.optional(v.string()),
  // Older rows can carry this flag. The linked task status now determines visibility.
  batchReleased: v.optional(v.boolean()),
  data: v.object({
    kind: v.literal("certificates"),
    pdfPage: v.optional(v.number()),
    pdfPageId: v.optional(v.string()),
    purchase: v.nullable(purchaseEvidence),
    previousPurchase: v.optional(purchaseEvidence),
  }),
})
  .index("by_taskId", ["taskId"])
  .index("by_batchTaskId", ["batchTaskId"])
