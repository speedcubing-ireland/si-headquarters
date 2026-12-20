import type { FunctionReturnType } from "convex/server"
import type { api } from "@/convex/_generated/api"
import { addIsoDays } from "@/convex/competitions/dates"
import { isValid, parseISO } from "date-fns"

export type Row = FunctionReturnType<
  typeof api.plugins.certificates.queries.list
>["page"][number]
export type Details = NonNullable<Row["details"]>
export type CompleteRow = Row & { details: Details }
export type BatchAction = "generate" | "plan" | "order"
export type SelectionAction = BatchAction | "pdf"

export const filters = [
  "All",
  "Unordered",
  "In review",
  "Ready to order",
  "Ordered",
  "Attention",
] as const
export type Filter = (typeof filters)[number]

export type StageTone = "done" | "active" | "idle" | "alert" | "muted"

export interface StageState {
  label: string
  tone: StageTone
}

export function deadlineState(details: Details, today: string) {
  const { orderStatus, dueDate } = details
  if (orderStatus === "done" || orderStatus === "cancelled") return "closed"
  if (dueDate === null || !isValid(parseISO(dueDate))) return "missing"
  if (dueDate < today) return "overdue"
  return dueDate <= addIsoDays(today, 7) ? "soon" : "later"
}

export function isUnordered(details: Row["details"]) {
  return (
    details === null ||
    (!details.orderRecorded && details.orderStatus !== "cancelled")
  )
}

export function matchesFilter(
  details: Row["details"],
  filter: Filter,
  today: string
) {
  if (filter === "All") return true
  if (filter === "Unordered") return isUnordered(details)
  if (!details) return filter === "Attention"
  const { orderStatus, orderRecorded, canva, designStatus } = details
  switch (filter) {
    case "Attention": {
      const state = deadlineState(details, today)
      return (
        (orderStatus === "done" && !orderRecorded) ||
        (state !== "closed" && (state !== "later" || canva?.status === "error"))
      )
    }
    case "In review":
      return designStatus === "awaiting-review"
    case "Ready to order":
      return details.canOrder
    case "Ordered":
      return orderRecorded
  }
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

export function designStage(d: Details): StageState {
  if (d.designStatus === "cancelled")
    return { label: "Cancelled", tone: "muted" }
  if (d.designStatus === "done" || d.designStatus === "awaiting-review")
    return { label: "Ready", tone: "done" }
  if (d.canva?.status === "error") return { label: "Failed", tone: "alert" }
  if (d.canva?.status === "running")
    return { label: "Creating", tone: "active" }
  if (d.canva?.status === "awaiting_manual_share")
    return { label: "Share", tone: "active" }
  if (d.canva?.url != null || d.designStatus === "in-progress")
    return { label: "Draft", tone: "active" }
  return { label: "To do", tone: "idle" }
}

export function approvalStage(d: Details): StageState {
  const tone =
    d.review.isOverridden || d.review.isApproved
      ? "done"
      : !d.review.hasReviews
        ? "muted"
        : d.designStatus === "awaiting-review"
          ? "active"
          : "idle"
  return { label: approvalLabel(d), tone }
}

export function orderLabel(d: Details) {
  if (d.orderRecorded) return "Order recorded"
  if (d.orderStatus === "done") return "Task complete, no order recorded"
  if (d.orderStatus === "cancelled") return "Cancelled"
  if (d.otherProject) return "Planned in another project"
  if (d.canOrder) return "Ready to order"
  if (d.designStatus === "awaiting-review") return "Awaiting approval"
  if (d.designStatus !== "done") return "Waiting for design"
  return "Order task not ready"
}

export function orderStage(d: Details): StageState {
  return {
    label: orderLabel(d),
    tone: d.orderRecorded
      ? "done"
      : d.orderStatus === "cancelled"
        ? "muted"
        : d.orderStatus === "done"
          ? "alert"
          : d.canOrder
            ? "active"
            : "idle",
  }
}

export function statusSummary(details: Row["details"]): StageState {
  if (!details) return { label: "Setup issue", tone: "alert" }
  if (details.orderStatus === "done") return orderStage(details)
  if (details.orderStatus === "cancelled")
    return { label: "Cancelled", tone: "muted" }
  if (details.canOrder) {
    return details.batch
      ? { label: "Planned · ready", tone: "active" }
      : { label: "Ready to order", tone: "done" }
  }
  if (details.batch || details.otherProject)
    return { label: "Planned", tone: "active" }
  if (details.designStatus === "awaiting-review")
    return { label: "In review", tone: "active" }
  if (details.canva?.status === "error")
    return { label: "Canva failed", tone: "alert" }
  if (details.canva?.status === "running")
    return { label: "Generating", tone: "active" }
  if (details.canva?.status === "awaiting_manual_share")
    return { label: "Share needed", tone: "active" }
  if (details.canva?.url != null || details.designStatus === "in-progress")
    return { label: "Draft", tone: "active" }
  if (details.designStatus === "done")
    return { label: "Design done", tone: "done" }
  if (details.designStatus === "cancelled")
    return { label: "Cancelled", tone: "muted" }
  return { label: "Needs design", tone: "idle" }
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
    label: "Generate designs",
    allows: (row: CompleteRow) => row.details.canGenerate,
  },
  { action: "pdf", label: "Download PDFs", allows: hasCanvaDesign },
  {
    action: "plan",
    label: "Create print batch",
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
  return actionSpecs.map(({ action, label, allows }) => ({
    action,
    label,
    eligible: rows.filter((row) => row.details.canEdit && allows(row)).length,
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
