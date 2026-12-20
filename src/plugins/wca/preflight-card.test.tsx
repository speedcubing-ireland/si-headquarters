import { useQuery } from "convex/react"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, test, vi } from "vitest"
import type { Id } from "@/convex/_generated/dataModel"
import type { TaskIntegrationCardRow } from "@/features/integrations/task-integration-card-shell"
import { PreflightCard } from "@/plugins/wca/preflight-card"

vi.mock("convex/react", () => ({ useQuery: vi.fn(), useMutation: vi.fn() }))

const row: TaskIntegrationCardRow = {
  _id: "row" as Id<"taskIntegrations">,
  _creationTime: 0,
  taskId: "task" as Id<"tasks">,
  definition: {
    id: "wca.preflight",
    label: "Preflight Checks",
    kind: "run",
    pluginId: "wca",
  },
  integrationId: "wca.preflight",
  status: "completed",
  lastMessage: null,
  lastRunAt: 123,
  runId: null,
  output: {
    kind: "wca_preflight",
    competitionId: "Test2027",
    policyVersion: "5.5",
    model: "test-model",
    report: {
      summary: "Review the results link.",
      findings: [
        {
          severity: "warning",
          title: "Check scoring software",
          evidence: "<script>unsafe()</script>",
          location: "Results tab",
          reference: "Additional checks",
          recommendation: "Use the ILR link.",
        },
      ],
    },
  },
}

test("renders advisory findings as plain text with source and action", () => {
  vi.mocked(useQuery).mockReturnValue({
    competitionId: "Test2027",
    configured: true,
  })
  const html = renderToStaticMarkup(<PreflightCard row={row} />)
  expect(html).toContain("Report ready")
  expect(html).toContain("Warnings (1)")
  expect(html).toContain("Results tab")
  expect(html).toContain("Use the ILR link.")
  expect(html).toContain("Additional checks")
  expect(html).toContain("&lt;script&gt;")
  expect(html).not.toContain("<script>")
})

test("hides stale findings when the linked competition changes", () => {
  vi.mocked(useQuery).mockReturnValue({
    competitionId: "Other2027",
    configured: true,
  })
  const html = renderToStaticMarkup(<PreflightCard row={row} />)
  expect(html).toContain("Link changed")
  expect(html).not.toContain("Check scoring software")
})

test.each(["running", "error"] as const)(
  "labels the previous report during a %s retry",
  (status) => {
    vi.mocked(useQuery).mockReturnValue({
      competitionId: "Test2027",
      configured: true,
    })
    const html = renderToStaticMarkup(
      <PreflightCard
        row={{
          ...row,
          status,
          lastMessage: status === "error" ? "Rate limited" : null,
        }}
      />
    )
    expect(html).toContain("Showing the previous successful review")
    expect(html).toContain("Check scoring software")
    expect(html).not.toContain("Report ready")
    expect(html).toContain(
      status === "error" ? "Rate limited" : "Checking competition"
    )
  }
)

test("disables checks and hides findings without a competition link", () => {
  vi.mocked(useQuery).mockReturnValue({ competitionId: null, configured: true })
  const html = renderToStaticMarkup(<PreflightCard row={row} />)
  expect(html).toContain("Link a WCA competition")
  expect(html).toContain("disabled")
  expect(html).not.toContain("Check scoring software")
})
