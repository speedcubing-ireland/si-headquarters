import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, test } from "vitest"
import { requireCompetitionId, requireTaskId } from "@/lib/convex-ids"
import { summarizeReviews } from "@/convex/tasks/reviews/reviewState"
import {
  byDeadline,
  byStart,
  countdown,
  matchesFilter,
  nextUnorderedCompetition,
  pdfPresetLabel,
  statusSummary,
  type Details,
  type Row,
} from "./board"
import { ProgressRail } from "./progress-rail"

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
  dueDate: null,
  pdfPage: 1,
  paused: false,
  submitStatus: null,
  review: summarizeReviews([{ approvedAt: null }], false),
  reviewers: [],
  canva: null,
  batch: null,
  otherProject: false,
  purchase: null,
}

function render(value: Details) {
  return renderToStaticMarkup(<ProgressRail details={value} />).replace(
    /<[^>]*>/g,
    " "
  )
}

describe("certificate board", () => {
  test("shows submission and approval separately in progress rail", () => {
    expect(render(details)).toMatch(/Ready.*Pending.*Waiting/)
    expect(matchesFilter(details, "In review", today)).toBe(true)
    expect(matchesFilter(details, "Ready to order", today)).toBe(false)
    expect(matchesFilter(details, "Unordered", today)).toBe(true)
    expect(
      render({
        ...details,
        review: summarizeReviews([], true),
        designStatus: "done",
        orderStatus: "done",
      })
    ).toMatch(/Override.*Ordered/)
    expect(render({ ...details, orderStatus: "cancelled" })).toContain(
      "Cancelled"
    )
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
      matchesFilter({ ...details, orderStatus: "done" }, "Attention", today)
    ).toBe(false)
    expect(
      matchesFilter({ ...details, orderStatus: "done" }, "Unordered", today)
    ).toBe(false)
  })

  test("orders attention by deadline with missing dates last", () => {
    const base = {
      competitionId: requireCompetitionId("comp"),
      flowId: requireTaskId("flow"),
      start: null,
      name: "Open",
    }
    const rows: Row[] = [null, "2027-03-26", "2027-03-22"].map((dueDate) => ({
      ...base,
      details: { ...details, dueDate },
    }))
    expect(rows.sort(byDeadline).map((row) => row.details?.dueDate)).toEqual([
      "2027-03-22",
      "2027-03-26",
      null,
    ])
  })

  test("sorts calendar dates across the clocks changing and puts undated work last", () => {
    const base = {
      competitionId: requireCompetitionId("comp"),
      flowId: requireTaskId("flow"),
      details,
      name: "Open",
    }
    const rows: Row[] = [null, "2027-03-29", "2027-03-26", "2027-03-27"].map(
      (start) => ({ ...base, start })
    )
    expect(
      rows.sort(byStart).map((row) => countdown(row.start, today))
    ).toEqual(["Today", "Tomorrow", "In 3 days", "Date TBC"])
  })

  test("identifies the next unordered competition and print preset label", () => {
    const ordered: Row = {
      competitionId: requireCompetitionId("c1"),
      flowId: requireTaskId("f1"),
      name: "Done Open",
      start: "2027-03-20",
      details: { ...details, orderStatus: "done" },
    }
    const next: Row = {
      competitionId: requireCompetitionId("c2"),
      flowId: requireTaskId("f2"),
      name: "Jan Comp",
      start: "2027-04-01",
      details: { ...details, orderStatus: "backlog" },
    }
    const later: Row = {
      competitionId: requireCompetitionId("c3"),
      flowId: requireTaskId("f3"),
      name: "Feb Comp",
      start: "2027-05-01",
      details: { ...details, orderStatus: "backlog" },
    }
    expect(nextUnorderedCompetition([later, ordered, next])?.name).toBe(
      "Jan Comp"
    )
    expect(nextUnorderedCompetition([ordered])).toBeNull()
    expect(pdfPresetLabel(2)).toBe(
      "PDF Print · CMYK · Crop marks & bleed · p.2"
    )
    expect(statusSummary(null).label).toBe("Setup issue")
  })
})
