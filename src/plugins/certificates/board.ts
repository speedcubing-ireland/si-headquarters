import type { FunctionReturnType } from "convex/server"
import type { api } from "@/convex/_generated/api"

export type Row = FunctionReturnType<
  typeof api.plugins.certificates.queries.list
>["page"][number]
export type Details = NonNullable<Row["details"]>
export type CompleteRow = Row & { details: Details }
export type BatchAction = "generate" | "plan" | "order"
export type SelectionAction = BatchAction | "pdf"

export function certificateStatus(d: Row["details"]) {
  if (!d) return "Setup incomplete"
  if (d.orderRecorded) return "Ordered"
  if (d.orderStatus === "done") return "Order unconfirmed"
  if (d.orderStatus === "cancelled" || d.designStatus === "cancelled")
    return "Cancelled"
  if (d.otherProject) return "Batched elsewhere"
  if (d.canOrder) return "Ready to order"
  if (d.designStatus === "done") return "Approved"
  if (d.designStatus === "awaiting-review") return "Awaiting review"
  if (d.canva?.status === "error") return "Failed"
  if (d.canva?.status === "running") return "Creating"
  if (d.canva?.status === "awaiting_manual_share") return "Needs sharing"
  if (d.canva?.url != null) return "Created"
  if (d.designStatus === "in-progress") return "In progress"
  return "Not started"
}

export function byStart(a: Row, b: Row) {
  return (
    (a.start ?? "9999-12-31").localeCompare(b.start ?? "9999-12-31") ||
    a.name.localeCompare(b.name)
  )
}

export function byDeadline(a: Row, b: Row) {
  const first = a.details?.dueDate ?? "9999-12-31"
  const second = b.details?.dueDate ?? "9999-12-31"
  return first.localeCompare(second) || byStart(a, b)
}

export function target({
  flowId,
  competitionId,
  details: { designId, orderId },
}: CompleteRow) {
  return { flowId, competitionId, designId, orderId }
}

export function approvalLabel({ review, designStatus }: Details) {
  if (review.isOverridden) return "Override"
  if (!review.hasReviews) return "Not required"
  if (review.isApproved) return "Approved"
  return designStatus === "awaiting-review"
    ? "Awaiting review"
    : "Not submitted"
}

export function hasSteps<T extends Row>(row: T): row is T & CompleteRow {
  return row.details !== null
}

export function hasCanvaDesign<T extends Row>(
  row: T
): row is T &
  CompleteRow & {
    details: Details & {
      canva: NonNullable<Details["canva"]> & { url: string }
    }
  } {
  return row.details?.canva?.url != null
}

const actionSpecs = [
  {
    action: "generate",
    label: "Create certificate blanks",
    allows: (row: CompleteRow) => row.details.canGenerate,
  },
  { action: "pdf", label: "Download PDFs", allows: hasCanvaDesign },
  {
    action: "plan",
    label: "Review batch",
    allows: (row: CompleteRow) => row.details.canPlan,
  },
  {
    action: "order",
    label: "Record order",
    allows: (row: CompleteRow) => row.details.canOrder,
  },
] as const satisfies readonly {
  action: SelectionAction
  label: string
  allows: (row: CompleteRow) => boolean
}[]

export function boardActions(rows: CompleteRow[]) {
  const batchId = rows[0]?.details.batch?.id
  const mixedBatches = rows.some((row) => row.details.batch?.id !== batchId)
  return actionSpecs.map(({ action, label, allows }) => ({
    action,
    label,
    eligible:
      action === "order" && mixedBatches
        ? 0
        : rows.filter((row) => row.details.canEdit && allows(row)).length,
  }))
}

export function earliestOrderDeadline(rows: CompleteRow[]) {
  return rows
    .flatMap(({ details }) =>
      details.dueDate !== null ? [details.dueDate] : []
    )
    .sort()
    .at(0)
}
