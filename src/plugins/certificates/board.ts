import type { FunctionReturnType } from "convex/server"
import type { api } from "@/convex/_generated/api"
import { addIsoDays } from "@/convex/competitions/dates"
import { MAX_BATCH_SIZE } from "@/convex/plugins/certificates/constants"
import { differenceInCalendarDays, isValid, parseISO } from "date-fns"

export type Row = FunctionReturnType<
  typeof api.plugins.certificates.queries.list
>["page"][number]
export type Details = NonNullable<Row["details"]>
export type CompleteRow = Row & { details: Details }
export type BatchAction = "generate" | "plan" | "order"
export type ViewMode = "grid" | "table"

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

export const PDF_PRINT_PRESET = {
  format: "PDF Print",
  colorSpace: "CMYK",
  marks: "Crop marks & bleed",
} as const

export function pdfPresetLabel(pageNumber: number) {
  return `${PDF_PRINT_PRESET.format} · ${PDF_PRINT_PRESET.colorSpace} · ${PDF_PRINT_PRESET.marks} · p.${String(pageNumber)}`
}

export function daysUntil(start: string | null, today: string): number | null {
  if (start === null || !isValid(parseISO(start))) return null
  return differenceInCalendarDays(parseISO(start), parseISO(today))
}

export function countdown(start: string | null, today: string) {
  const days = daysUntil(start, today)
  if (days === null) return "Date TBC"
  if (days === 0) return "Today"
  if (days === 1) return "Tomorrow"
  return days < 0 ? `${String(-days)}d ago` : `In ${String(days)} days`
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
    (details.orderStatus !== "done" && details.orderStatus !== "cancelled")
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
  const { orderStatus, canva, designStatus } = details
  switch (filter) {
    case "Attention": {
      const state = deadlineState(details, today)
      return (
        state !== "closed" && (state !== "later" || canva?.status === "error")
      )
    }
    case "In review":
      return designStatus === "awaiting-review"
    case "Ready to order":
      return details.canOrder
    case "Ordered":
      return orderStatus === "done"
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
  if (!review.hasReviews) return "Exempt"
  if (review.isApproved) return "Approved"
  return designStatus === "awaiting-review" ? "Pending" : "Waiting"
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
  if (d.review.isOverridden) return { label: "Override", tone: "done" }
  if (!d.review.hasReviews) return { label: "Exempt", tone: "muted" }
  if (d.review.isApproved) return { label: "Approved", tone: "done" }
  if (d.designStatus === "awaiting-review")
    return { label: "Pending", tone: "active" }
  return { label: "Waiting", tone: "idle" }
}

export function orderStage(d: Details): StageState {
  if (d.orderStatus === "done") return { label: "Ordered", tone: "done" }
  if (d.orderStatus === "cancelled")
    return { label: "Cancelled", tone: "muted" }
  if (d.batch || d.otherProject) return { label: "Planned", tone: "active" }
  if (d.canOrder) return { label: "Ready", tone: "active" }
  return { label: "Waiting", tone: "idle" }
}

export function statusSummary(details: Row["details"]): StageState {
  if (!details) return { label: "Setup issue", tone: "alert" }
  if (details.orderStatus === "done") return { label: "Ordered", tone: "done" }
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

export function nextUnorderedCompetition(rows: Row[]): Row | null {
  const candidates = rows
    .filter((row) => isUnordered(row.details))
    .sort(byStart)
  return candidates[0] ?? null
}

export function suggestedBatch(rows: Row[]): CompleteRow[] {
  return rows
    .filter((row): row is CompleteRow => {
      const d = row.details
      return (
        d?.canEdit === true &&
        isUnordered(d) &&
        (d.canOrder || d.canGenerate || d.canPlan)
      )
    })
    .sort(byStart)
    .slice(0, MAX_BATCH_SIZE)
}

export function hasCanvaDesign(row: Row): row is CompleteRow & {
  details: Details & { canva: NonNullable<Details["canva"]> & { url: string } }
} {
  return row.details?.canva?.url != null
}
