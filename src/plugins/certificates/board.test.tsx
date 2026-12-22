import type { Id } from "@/convex/_generated/dataModel"
import { renderToStaticMarkup } from "react-dom/server"
import { CertificateItem, BatchMembers } from "./certificate-item"
import { describe, expect, test, vi } from "vitest"
import CertificateWorkbench from "./workbench"
import type { ProjectPageData } from "@/features/shared/page-data"
import { usePaginatedQuery, useQuery } from "convex/react"
import {
  requireProjectId,
  requireCompetitionId,
  requireTaskId,
} from "@/lib/convex-ids"
import { summarizeReviews } from "@/convex/tasks/reviews/reviewState"
import {
  approvalLabel,
  boardActions,
  byDeadline,
  byStart,
  certificateStatus,
  earliestOrderDeadline,
  type CompleteRow,
  type Details,
} from "./board"

vi.mock("@tanstack/react-router", () => ({
  Link: "a",
  useNavigate: vi.fn(),
  useSearch: () => ({}),
}))
vi.mock("convex/react", () => ({
  useMutation: vi.fn(),
  useQuery: vi.fn(),
  usePaginatedQuery: vi.fn(),
}))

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
  test("summarises the current step and treats a completed print task as ordered", () => {
    expect(certificateStatus(null)).toBe("Setup incomplete")
    expect(certificateStatus({ ...details, designStatus: "to-do" })).toBe(
      "Not started"
    )
    expect(certificateStatus(details)).toBe("Awaiting review")
    expect(approvalLabel(details)).toBe("Awaiting review")
    expect(
      certificateStatus({ ...details, designStatus: "done", canOrder: true })
    ).toBe("Ready to order")
    expect(certificateStatus({ ...details, orderStatus: "done" })).toBe(
      "Ordered"
    )
    expect(certificateStatus({ ...details, orderStatus: "cancelled" })).toBe(
      "Cancelled"
    )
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
      row({ canPlan: false }),
      row({ canPlan: true, canGenerate: true }),
    ])
    expect(actions.map(({ eligible }) => eligible)).toEqual([1, 0, 1])
    expect(actions.every(({ eligible }) => eligible < 2)).toBe(true)
    expect(
      boardActions([row({ canEdit: false })]).every(({ eligible }) => !eligible)
    ).toBe(true)
  })
})

test("the picker stays compact and competitions without artwork have no preview frame", () => {
  const picker = renderToStaticMarkup(
    <CertificateItem
      row={row()}
      selected={false}
      selectionFull={false}
      onSelect={vi.fn()}
      openDetails={vi.fn()}
    />
  )
  expect(picker).toContain('role="checkbox"')
  expect(picker).toContain("Awaiting review")
  expect(picker).not.toContain("Set up design")
  const batch = renderToStaticMarkup(<BatchMembers rows={[row()]} />)
  expect(batch).toContain("Awaiting review")
  expect(batch).not.toContain("Loading certificate preview")
})

test("review and active batches show the saved artwork without opening a batch", () => {
  const designed = row({
    designStatus: "in-progress",
    pdfPage: 3,
    pdfPageId: "third",
    canva: {
      id: "integration" as Id<"taskIntegrations">,
      designId: "design",
      status: "awaiting_manual_share",
      url: "https://example.com/design",
      message: null,
    },
  })
  const picker = renderToStaticMarkup(
    <CertificateItem
      row={designed}
      selected
      selectionFull={false}
      onSelect={vi.fn()}
      openDetails={vi.fn()}
    />
  )
  expect(picker).toContain("Needs sharing")
  expect(picker).not.toContain("Loading certificate preview")
  const review = renderToStaticMarkup(
    <BatchMembers
      rows={[designed, { ...row(), flowId: requireTaskId("other") }]}
    />
  )
  expect(review.match(/Loading certificate preview/g)).toHaveLength(1)
  expect(review).toContain("Page 3")
  const batch = {
    id: requireTaskId("batch"),
    name: "Spring print run",
    dueDate: null,
  }
  const unfinished = {
    ...row({
      batch,
      orderId: requireTaskId("second-order"),
      canPlan: false,
      canGenerate: true,
      designStatus: "to-do",
    }),
    flowId: requireTaskId("second"),
    name: "Galway Spring",
  }
  const ready = {
    ...row({
      batch,
      orderId: requireTaskId("ready-order"),
      canPlan: false,
      canOrder: true,
      designStatus: "done",
    }),
    flowId: requireTaskId("ready"),
  }
  const batchedDesign = {
    ...designed,
    details: { ...designed.details, batch, canPlan: false },
  }
  const members = [batchedDesign, unfinished, ready]
  vi.mocked(useQuery).mockReturnValueOnce({
    members: [unfinished],
    completion: {
      ready: false,
      blockers: [
        {
          flowId: unfinished.flowId,
          name: unfinished.name,
          reason: "Design incomplete",
        },
      ],
    },
  })
  vi.mocked(usePaginatedQuery).mockReturnValue({
    status: "Exhausted",
    isLoading: false,
    loadMore: vi.fn(),
    results: [
      ...members,
      {
        ...row({ orderRecorded: true, orderStatus: "done" }),
        flowId: requireTaskId("closed"),
        name: "Finished competition",
      },
    ],
  })
  const workbench = (
    <CertificateWorkbench
      project={
        { _id: requireProjectId("project"), canUpdate: true } as ProjectPageData
      }
      actions={null}
    />
  )
  const active = renderToStaticMarkup(workbench)
  expect(active).not.toContain("Select competitions for printing")
  expect(active).not.toContain("Review batch")
  expect(active).toContain("Spring print run")
  expect(active).toContain("Loading certificate preview")
  expect(active).toContain("Create certificate blank")
  expect(active).toContain("Download PDF")
  expect(active).toContain("Edit batch")
  expect(active).toContain("Ready to order")
  expect(active).toMatch(
    /<button[^>]* disabled=""[^>]*>Mark batch ordered<\/button>/
  )
  expect(active).toContain(">1 blocker</button>")
  expect(active).not.toContain("Record order")
  expect(active).not.toContain("Open batch")
  expect(active).not.toContain("Finished competition")

  const completion = {
    ready: true,
    orderIds: members.map(({ details }) => details.orderId),
  }
  vi.mocked(useQuery).mockReturnValueOnce({ members: [ready], completion })
  expect(renderToStaticMarkup(workbench)).toMatch(
    /<button[^>]* disabled=""[^>]*>Mark batch ordered<\/button>/
  )
  vi.mocked(useQuery).mockReturnValueOnce({ members, completion })
  const readyButton = /<button[^>]*>Mark batch ordered<\/button>/.exec(
    renderToStaticMarkup(workbench)
  )?.[0]
  expect(readyButton).toBeDefined()
  expect(readyButton).not.toContain(' disabled=""')
})
