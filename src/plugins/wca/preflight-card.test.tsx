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
    model: "gemini-helium",
    report: {
      summary: "Review the results link.",
      passedChecks: ["Name, short name, ID & whitespace"],
      findings: [
        {
          severity: "warning",
          category: "tabs",
          wcaArea: "tabs",
          source: "auto",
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

test("renders advisory findings as plain text with direct fix links, source badge, and passed checks", () => {
  vi.mocked(useQuery).mockReturnValue({
    competitionId: "Test2027",
    competitionUrl:
      "https://www.worldcubeassociation.org/competitions/Test2027",
    configured: true,
  })
  const html = renderToStaticMarkup(<PreflightCard row={row} />)
  expect(html).toContain("Report ready")
  expect(html).toContain("All (1)")
  expect(html).toContain("Warnings (1)")
  expect(html).toContain("Tabs &amp; info")
  expect(html).toContain("Auto")
  expect(html).toContain("Results tab")
  expect(html).toContain("Use the ILR link.")
  expect(html).toContain("Additional checks")
  expect(html).toContain("Gemini Helium")
  expect(html).toContain("1 automated check passed")
  expect(html).toContain("&lt;script&gt;")
  expect(html).not.toContain("<script>")
  expect(html).toContain("Edit on WCA:")
  expect(html).toContain("Edit Tabs")
  expect(html).toContain(
    "https://www.worldcubeassociation.org/competitions/Test2027/edit"
  )
  expect(html).toContain(
    "https://www.worldcubeassociation.org/competitions/Test2027/events/edit"
  )
  expect(html).toContain(
    "https://www.worldcubeassociation.org/competitions/Test2027/schedule/edit"
  )
  expect(html).toContain(
    "https://www.worldcubeassociation.org/competitions/Test2027/tabs"
  )
})

test("hides stale findings when the linked competition changes", () => {
  vi.mocked(useQuery).mockReturnValue({
    competitionId: "Other2027",
    competitionUrl:
      "https://www.worldcubeassociation.org/competitions/Other2027",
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
      competitionUrl:
        "https://www.worldcubeassociation.org/competitions/Test2027",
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

test("disables checks and prompts for Gemini API key when unconfigured", () => {
  vi.mocked(useQuery).mockReturnValue({
    competitionId: "Test2027",
    competitionUrl: null,
    configured: false,
  })
  const html = renderToStaticMarkup(<PreflightCard row={row} />)
  expect(html).toContain("Gemini API key")
  expect(html).toContain("disabled")
})

test("disables checks and hides findings without a competition link", () => {
  vi.mocked(useQuery).mockReturnValue({
    competitionId: null,
    competitionUrl: null,
    configured: true,
  })
  const html = renderToStaticMarkup(<PreflightCard row={row} />)
  expect(html).toContain("Link a WCA competition")
  expect(html).toContain("disabled")
  expect(html).not.toContain("Check scoring software")
})

test("omits edit links when the linked WCA URL is unavailable", () => {
  vi.mocked(useQuery).mockReturnValue({
    competitionId: "Test2027",
    competitionUrl: null,
    configured: true,
  })
  const html = renderToStaticMarkup(<PreflightCard row={row} />)
  expect(html).not.toContain("Edit on WCA:")
  expect(html).not.toContain("Edit Tabs")
})
