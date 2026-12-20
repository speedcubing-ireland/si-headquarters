import { describe, expect, test } from "vitest"
import { requireCompetitionId, requireTaskId } from "@/lib/convex-ids"
import { summarizeReviews } from "@/convex/tasks/reviews/reviewState"
import {
  approvalLabel,
  boardActions,
  byDeadline,
  byStart,
  designStage,
  earliestOrderDeadline,
  matchesFilter,
  orderLabel,
  type CompleteRow,
  type Details,
} from "./board"

const today = "2027-03-26"
const details: Details = {
  canEdit: true,
  canGenerate: false,
  canLinkExisting: false,
  canPlan: true,
  canOrder: false,
  designId: requireTaskId("design"),
  orderId: requireTaskId("order"),
  designStatus: "awaiting-review",
  orderStatus: "backlog",
  orderRecorded: false,
  dueDate: null,
  pdfPage: 1,
  pdfPageId: null,
  paused: false,
  submitStatus: null,
  review: summarizeReviews([{ approvedAt: null }], false),
  reviewers: [],
  canva: null,
  batch: null,
  otherProject: false,
  purchase: null,
  previousPurchase: null,
}

function row(overrides: Partial<Details> = {}): CompleteRow {
  return {
    competitionId: requireCompetitionId("comp"),
    flowId: requireTaskId("flow"),
    inactiveReason: null,
    start: null,
    name: "Open",
    details: { ...details, ...overrides },
  }
}

describe("certificate board", () => {
  test("distinguishes design, approval and actual purchase evidence", () => {
    expect(designStage(details).label).toBe("Ready")
    expect(approvalLabel(details)).toBe("Awaiting review")
    expect(orderLabel(details)).toBe("Awaiting approval")
    expect(matchesFilter(details, "In review", today)).toBe(true)
    expect(matchesFilter(details, "Ready to order", today)).toBe(false)

    const done = { ...details, orderStatus: "done" } as const
    expect(orderLabel(done)).toBe("Task complete, no order recorded")
    expect(matchesFilter(done, "Ordered", today)).toBe(false)
    expect(matchesFilter(done, "Attention", today)).toBe(true)
    expect(orderLabel({ ...done, orderRecorded: true })).toBe("Order recorded")
    expect(
      matchesFilter({ ...done, orderRecorded: true }, "Ordered", today)
    ).toBe(true)
  })

  test("attention covers missing dates and the next week, excluding closed orders", () => {
    expect(matchesFilter(null, "Attention", today)).toBe(true)
    expect(matchesFilter(details, "Attention", today)).toBe(true)
    expect(
      matchesFilter({ ...details, dueDate: "2027-04-02" }, "Attention", today)
    ).toBe(true)
    expect(
      matchesFilter({ ...details, dueDate: "2027-04-03" }, "Attention", today)
    ).toBe(false)
    expect(
      matchesFilter(
        { ...details, orderStatus: "done", orderRecorded: true },
        "Attention",
        today
      )
    ).toBe(false)
  })

  test("orders deadlines with missing dates last; uses earliest date for a batch", () => {
    const rows = [null, "2027-03-26", "2027-03-22"].map((dueDate) =>
      row({ dueDate })
    )
    expect(earliestOrderDeadline(rows)).toBe("2027-03-22")
    expect(rows.sort(byDeadline).map((value) => value.details.dueDate)).toEqual(
      ["2027-03-22", "2027-03-26", null]
    )
  })

  test("sorts calendar dates across the clocks changing and puts undated work last", () => {
    const rows = [null, "2027-03-29", "2027-03-26", "2027-03-27"].map(
      (start) => ({ ...row(), start })
    )
    expect(rows.sort(byStart).map((value) => value.start)).toEqual([
      "2027-03-26",
      "2027-03-27",
      "2027-03-29",
      null,
    ])
  })

  test("does not mistake a mixed selection for a shared action", () => {
    const actions = boardActions([
      row({ canPlan: false, canOrder: true }),
      row({ canPlan: true, canGenerate: true, canOrder: false }),
    ])
    expect(actions.map(({ eligible }) => eligible)).toEqual([1, 0, 1, 1])
    expect(actions.every(({ eligible }) => eligible < 2)).toBe(true)
    expect(
      boardActions([row({ canEdit: false })]).every(({ eligible }) => !eligible)
    ).toBe(true)
  })
})
