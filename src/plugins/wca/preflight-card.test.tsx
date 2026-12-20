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

test("renders competition name title, findings with tab context, direct fix links, and bottom actions without filter tabs or metadata noise", () => {
  vi.mocked(useQuery).mockReturnValue({
    competitionId: "Test2027",
    competitionName: "Castletown Showdown 2027",
    competitionUrl:
      "https://www.worldcubeassociation.org/competitions/Test2027",
    configured: true,
  })
  const html = renderToStaticMarkup(<PreflightCard row={row} />)
  expect(html).toContain("Report ready")
  expect(html).toContain("Castletown Showdown 2027")
  expect(html).not.toContain("All (1)")
  expect(html).not.toContain("Warnings (1)")
  expect(html).not.toContain("Edit on WCA:")
  expect(html).not.toContain("Tabs &amp; info")
  expect(html).toContain("Results tab")
  expect(html).toContain("Use the ILR link.")
  expect(html).toContain("Additional checks")
  expect(html).toContain("Gemini Helium")
  expect(html).toContain("1 automated check passed")
  expect(html).toContain("&lt;script&gt;")
  expect(html).not.toContain("<script>")
  expect(html).toContain("Edit Results tab")
  expect(html).toContain(
    "https://www.worldcubeassociation.org/competitions/Test2027/tabs"
  )
  expect(html).toContain("Run again")
  expect(html).toContain("Copy report")
  expect(html).toContain('data-slot="card-footer"')
})

test("hides stale findings when the linked competition changes", () => {
  vi.mocked(useQuery).mockReturnValue({
    competitionId: "Other2027",
    competitionName: "Other Open 2027",
    competitionUrl:
      "https://www.worldcubeassociation.org/competitions/Other2027",
    configured: true,
  })
  const html = renderToStaticMarkup(<PreflightCard row={row} />)
  expect(html).toContain("Link changed")
  expect(html).not.toContain("Check scoring software")
  expect(html).not.toContain("Copy report")
})

test.each(["running", "error"] as const)(
  "labels the previous report during a %s retry",
  (status) => {
    vi.mocked(useQuery).mockReturnValue({
      competitionId: "Test2027",
      competitionName: "Castletown Showdown 2027",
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
    competitionName: "Castletown Showdown 2027",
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
    competitionName: null,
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
    competitionName: null,
    competitionUrl: null,
    configured: true,
  })
  const html = renderToStaticMarkup(<PreflightCard row={row} />)
  expect(html).toContain("Test2027")
  expect(html).not.toContain("Edit Tabs")
})

test("uses neutral badge without counts when findings exist and green badge when clean", () => {
  vi.mocked(useQuery).mockReturnValue({
    competitionId: "Test2027",
    competitionName: "Castletown Showdown 2027",
    competitionUrl:
      "https://www.worldcubeassociation.org/competitions/Test2027",
    configured: true,
  })

  const withWarning = renderToStaticMarkup(<PreflightCard row={row} />)
  expect(withWarning).toContain('data-variant="outline"')
  expect(withWarning).toContain(">Report ready<")

  const clean = renderToStaticMarkup(
    <PreflightCard
      row={{
        ...row,
        output: {
          kind: "wca_preflight",
          competitionId: "Test2027",
          policyVersion: "5.5",
          model: "gemini-helium",
          report: {
            summary: "Looks good.",
            passedChecks: ["Name, short name, ID & whitespace"],
            findings: [],
          },
        },
      }}
    />
  )
  expect(clean).toContain('data-slot="badge" data-variant="default"')
  expect(clean).toContain("No issues flagged")
})

test("dims previous report while running and shows expand control for multiple findings", () => {
  vi.mocked(useQuery).mockReturnValue({
    competitionId: "Test2027",
    competitionName: "Castletown Showdown 2027",
    competitionUrl:
      "https://www.worldcubeassociation.org/competitions/Test2027",
    configured: true,
  })
  const multiRow: TaskIntegrationCardRow = {
    ...row,
    status: "running",
    output: {
      kind: "wca_preflight",
      competitionId: "Test2027",
      policyVersion: "5.5",
      model: "gemini-helium",
      report: {
        summary: "Fix the event first.",
        passedChecks: [],
        findings: [
          {
            severity: "error",
            category: "events",
            wcaArea: "events",
            source: "auto",
            title: "Invalid event",
            evidence: "fto is unofficial.",
            location: "Events tab",
            reference: "Policy 1",
            recommendation: "Remove fto.",
          },
          {
            severity: "warning",
            category: "tabs",
            wcaArea: "tabs",
            source: "ai",
            title: "Check results link",
            evidence: "External link found.",
            location: "Results tab",
            reference: "Additional checks",
            recommendation: "Use ILR.",
          },
        ],
      },
    },
  }
  const html = renderToStaticMarkup(<PreflightCard row={multiRow} />)
  expect(html).toContain("opacity-60")
  expect(html).toContain("Collapse all")
  expect(html).toContain(">Errors<")
  expect(html).toContain(">Warnings<")
})
