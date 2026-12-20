import { useQuery } from "convex/react"
import { ClipboardCheckIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { api } from "@/convex/_generated/api"
import { requirementsUrl } from "@/convex/plugins/wca/preflightReport"
import {
  TaskIntegrationCardShell,
  type TaskIntegrationCardRow,
} from "@/features/integrations/task-integration-card-shell"
import { formatDateTime } from "@/lib/format/dates"

const groups = [
  { severity: "error", label: "Errors", variant: "destructive" },
  { severity: "warning", label: "Warnings", variant: "secondary" },
  { severity: "manual", label: "Manual checks", variant: "outline" },
] as const

export function PreflightCard({ row }: { row: TaskIntegrationCardRow }) {
  const setup = useQuery(api.plugins.wca.preflightStatus.forTask, {
    taskId: row.taskId,
  })
  const output = row.output?.kind === "wca_preflight" ? row.output : null
  const reviewedAt = output?.reviewedAt ?? row.lastRunAt
  const outdated =
    setup !== undefined &&
    output !== null &&
    output.competitionId !== setup.competitionId

  return (
    <TaskIntegrationCardShell
      icon={<ClipboardCheckIcon className="size-4 text-blue-600" />}
      row={row}
      statusLabel={
        row.status === "completed" && output
          ? outdated
            ? "Link changed"
            : "Report ready"
          : undefined
      }
      actions={({ actions, status }) => (
        <Button
          type="button"
          variant="outline"
          disabled={
            setup?.configured !== true ||
            setup.competitionId === null ||
            status === "running" ||
            actions.pending === "run"
          }
          onClick={() => {
            if (setup?.competitionId != null) {
              void actions.run({
                expectedWcaCompetitionId: setup.competitionId,
              })
            }
          }}
        >
          {status === "running"
            ? "Checking competition…"
            : output
              ? "Run again"
              : "Run checks"}
        </Button>
      )}
    >
      <div className="space-y-3 text-sm wrap-anywhere">
        {setup?.competitionId === null ? (
          <p>Link a WCA competition before running checks.</p>
        ) : setup !== undefined ? (
          <p className="text-muted-foreground">
            Check through the WCA page with AI for common issues Competition:{" "}
            {setup.competitionId}
          </p>
        ) : null}
        {setup?.configured === false ? (
          <p>
            Ask an administrator to configure the OpenRouter API key in Convex.
          </p>
        ) : null}
        {row.status === "running" ? (
          <p role="status">
            Checks can take a few minutes. You can close this page and return
            later.
          </p>
        ) : null}
        {outdated ? (
          <p>
            The last report was for {output.competitionId}. Run checks on the
            current competition to get a new report.
          </p>
        ) : output !== null && setup !== undefined ? (
          <>
            {row.status !== "completed" ? (
              <p className="font-medium">
                Showing the previous successful review.
              </p>
            ) : null}
            <p>{output.report.summary}</p>
            {output.report.findings.length === 0 ? (
              <p>No issues flagged.</p>
            ) : null}
            {groups.map(({ severity, label, variant }) => {
              const findings = output.report.findings.filter(
                (item) => item.severity === severity
              )
              if (findings.length === 0) return null
              return (
                <section key={severity} className="space-y-2">
                  <Badge variant={variant}>
                    {label} ({findings.length})
                  </Badge>
                  {findings.map((item) => (
                    <details
                      key={JSON.stringify(item)}
                      className="rounded-md border p-3"
                    >
                      <summary className="cursor-pointer font-medium">
                        {item.title}{" "}
                        <span className="font-normal text-muted-foreground">
                          · {item.location}
                        </span>
                      </summary>
                      <div className="mt-2 space-y-2">
                        <p>{item.evidence}</p>
                        <p className="font-medium">{item.recommendation}</p>
                        <p className="text-xs text-muted-foreground">
                          {item.reference}
                        </p>
                      </div>
                    </details>
                  ))}
                </section>
              )
            })}
            <p className="text-xs text-muted-foreground">
              {reviewedAt !== null ? formatDateTime(reviewedAt) : null} ·{" "}
              {output.model} ·{" "}
              <a
                className="underline"
                href={requirementsUrl}
                target="_blank"
                rel="noreferrer"
              >
                WCA requirements
              </a>{" "}
              (reviewed v{output.policyVersion})
            </p>
          </>
        ) : null}
      </div>
    </TaskIntegrationCardShell>
  )
}
