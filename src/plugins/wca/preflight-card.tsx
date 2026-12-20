import { useQuery } from "convex/react"
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  CheckCircle2Icon,
  CheckIcon,
  ChevronDownIcon,
  ClipboardCheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  EyeIcon,
} from "lucide-react"
import { useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { api } from "@/convex/_generated/api"
import type { TaskIntegrationOutput } from "@/convex/integrations/taskIntegrations/validators"
import {
  type PreflightCategory,
  requirementsUrl,
} from "@/convex/plugins/wca/preflightReport"
import {
  TaskIntegrationCardShell,
  type TaskIntegrationCardRow,
} from "@/features/integrations/task-integration-card-shell"
import { formatDateTime } from "@/lib/format/dates"
import { cn } from "@/lib/utils"
import {
  type WcaEditLink,
  wcaEditLinkForArea,
  wcaEditLinks,
} from "@/plugins/wca/wca-edit-links"

type StoredPreflightOutput = Extract<
  NonNullable<TaskIntegrationOutput>,
  { kind: "wca_preflight" }
>
type StoredPreflightFinding =
  StoredPreflightOutput["report"]["findings"][number]
type Severity = StoredPreflightFinding["severity"]

const SEVERITY_META = {
  error: {
    label: "Errors",
    actionLabel: "Fix",
    icon: AlertCircleIcon,
    accent: "border-l-red-500 dark:border-l-red-400",
    pillActive:
      "border-red-500/50 bg-red-500/15 text-red-700 dark:text-red-300",
    pillIdle:
      "border-border text-red-700 hover:bg-red-500/10 dark:text-red-400",
    iconClass: "text-red-600 dark:text-red-400",
  },
  warning: {
    label: "Warnings",
    actionLabel: "Fix",
    icon: AlertTriangleIcon,
    accent: "border-l-amber-500 dark:border-l-amber-400",
    pillActive:
      "border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-300",
    pillIdle:
      "border-border text-amber-800 hover:bg-amber-500/10 dark:text-amber-400",
    iconClass: "text-amber-600 dark:text-amber-400",
  },
  manual: {
    label: "Manual checks",
    actionLabel: "Verify",
    icon: EyeIcon,
    accent: "border-l-slate-400 dark:border-l-slate-500",
    pillActive: "border-slate-400/60 bg-slate-500/15 text-foreground",
    pillIdle: "border-border text-muted-foreground hover:bg-muted",
    iconClass: "text-muted-foreground",
  },
} as const

const CATEGORY_LABELS: Record<PreflightCategory, string> = {
  naming: "Naming",
  venue: "Venue & pin",
  events: "Events",
  schedule: "Schedule",
  registration: "Registration",
  tabs: "Tabs & info",
  policy: "WCAT policy",
}

const MODEL_LABELS: Record<string, string> = {
  "gemini-helium": "Gemini Helium",
}

function displayModelName(model: string): string {
  return MODEL_LABELS[model] ?? model
}

function formatReportAsMarkdown(
  competitionId: string,
  summary: string,
  findings: readonly StoredPreflightFinding[]
): string {
  const lines = [`**Preflight checks — ${competitionId}**`, "", summary]
  for (const severity of ["error", "warning", "manual"] as const) {
    const items = findings.filter((item) => item.severity === severity)
    if (items.length === 0) continue
    lines.push(
      "",
      `**${SEVERITY_META[severity].label} (${String(items.length)})**`
    )
    for (const item of items) {
      lines.push(
        `- [ ] **${item.title}** (${item.location}) — ${item.recommendation}`
      )
    }
  }
  return lines.join("\n")
}

function FindingRow({
  item,
  editLinks,
}: {
  item: StoredPreflightFinding
  editLinks: readonly WcaEditLink[]
}) {
  const meta = SEVERITY_META[item.severity]
  const Icon = meta.icon
  const directLink = wcaEditLinkForArea(editLinks, item.wcaArea)

  return (
    <details
      open={item.severity === "error"}
      className={cn(
        "group rounded-md border border-l-3 bg-card transition-colors",
        meta.accent
      )}
    >
      <summary className="flex cursor-pointer list-none items-start gap-2.5 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
        <Icon
          className={cn("mt-0.5 size-4 shrink-0", meta.iconClass)}
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="leading-snug font-medium text-foreground">
              {item.title}
            </span>
            {item.category !== undefined ? (
              <Badge
                variant="outline"
                className="h-4.5 px-1.5 text-[11px] font-normal text-muted-foreground"
              >
                {CATEGORY_LABELS[item.category]}
              </Badge>
            ) : null}
            {item.source === "auto" ? (
              <Badge
                variant="secondary"
                className="h-4.5 px-1.5 text-[11px] font-normal"
              >
                Auto
              </Badge>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">{item.location}</p>
        </div>
        <ChevronDownIcon
          className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <div className="space-y-2.5 border-t px-3 py-3 text-sm">
        <p className="leading-relaxed text-foreground/90">{item.evidence}</p>
        <div className="flex flex-col gap-2 rounded-md bg-muted/50 px-3 py-2.5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-0.5">
            <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              {meta.actionLabel}
            </p>
            <p className="leading-snug font-medium text-foreground">
              {item.recommendation}
            </p>
          </div>
          {directLink !== undefined ? (
            <a
              href={directLink.href}
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center gap-1 self-start rounded-md border bg-background px-2.5 py-1 text-xs font-medium text-foreground shadow-xs transition-colors hover:bg-muted"
            >
              Edit {directLink.label}
              <ExternalLinkIcon className="size-3" aria-hidden="true" />
            </a>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">{item.reference}</p>
      </div>
    </details>
  )
}

export function PreflightCard({ row }: { row: TaskIntegrationCardRow }) {
  const setup = useQuery(api.plugins.wca.preflightStatus.forTask, {
    taskId: row.taskId,
  })
  const [filter, setFilter] = useState<Severity | "all">("all")
  const [copied, setCopied] = useState(false)

  const output = row.output?.kind === "wca_preflight" ? row.output : null
  const editLinks = wcaEditLinks(setup?.competitionUrl)
  const reviewedAt = output?.reviewedAt ?? row.lastRunAt
  const outdated =
    setup !== undefined &&
    output !== null &&
    output.competitionId !== setup.competitionId

  const findings = output?.report.findings ?? []
  const passedChecks = output?.report.passedChecks ?? []
  const counts: Record<Severity, number> = {
    error: findings.filter((item) => item.severity === "error").length,
    warning: findings.filter((item) => item.severity === "warning").length,
    manual: findings.filter((item) => item.severity === "manual").length,
  }
  const activeFilter: Severity | "all" =
    filter !== "all" && counts[filter] === 0 ? "all" : filter
  const visibleFindings =
    activeFilter === "all"
      ? findings
      : findings.filter((item) => item.severity === activeFilter)

  function handleCopy() {
    if (output === null) return
    const text = formatReportAsMarkdown(
      output.competitionId,
      output.report.summary,
      findings
    )
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      window.setTimeout(() => {
        setCopied(false)
      }, 2000)
    })
  }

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
      <div className="space-y-4 text-sm wrap-anywhere">
        {setup?.competitionId === null ? (
          <p className="text-muted-foreground">
            Link a WCA competition before running checks.
          </p>
        ) : setup !== undefined ? (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b pb-3">
            <div className="flex items-center gap-2 text-sm">
              {setup.competitionUrl !== null && setup.competitionUrl !== "" ? (
                <a
                  href={setup.competitionUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-foreground hover:underline"
                >
                  {setup.competitionId}
                  <ExternalLinkIcon
                    className="size-3 text-muted-foreground"
                    aria-hidden="true"
                  />
                </a>
              ) : (
                <span className="font-medium text-foreground">
                  {setup.competitionId}
                </span>
              )}
            </div>
            {editLinks.length > 0 ? (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                <span className="text-muted-foreground">Edit on WCA:</span>
                {editLinks.map((link) => (
                  <a
                    key={link.label}
                    className="inline-flex items-center gap-0.5 text-muted-foreground transition-colors hover:text-foreground hover:underline"
                    href={link.href}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {link.label}
                    <ExternalLinkIcon className="size-2.5" aria-hidden="true" />
                  </a>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {setup?.configured === false ? (
          <p className="text-muted-foreground">
            Ask an administrator to configure the Gemini API key in Convex.
          </p>
        ) : null}

        {row.status === "running" ? (
          <p role="status" className="text-muted-foreground">
            Checks can take a few minutes. You can close this page and return
            later.
          </p>
        ) : null}

        {outdated ? (
          <p className="text-muted-foreground">
            The last report was for {output.competitionId}. Run checks on the
            current competition to get a new report.
          </p>
        ) : output !== null && setup !== undefined ? (
          <>
            {row.status !== "completed" ? (
              <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-900 dark:text-amber-200">
                Showing the previous successful review.
              </p>
            ) : null}

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {findings.length > 0 ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setFilter("all")
                        }}
                        aria-pressed={activeFilter === "all"}
                        className={cn(
                          "inline-flex h-7 items-center rounded-full border px-2.5 text-xs font-medium transition-colors",
                          activeFilter === "all"
                            ? "border-foreground/30 bg-foreground/10 text-foreground"
                            : "border-border text-muted-foreground hover:bg-muted"
                        )}
                      >
                        All ({findings.length})
                      </button>
                      {(["error", "warning", "manual"] as const).map(
                        (severity) => {
                          const count = counts[severity]
                          if (count === 0) return null
                          const meta = SEVERITY_META[severity]
                          const isSelected = activeFilter === severity
                          return (
                            <button
                              key={severity}
                              type="button"
                              onClick={() => {
                                setFilter(isSelected ? "all" : severity)
                              }}
                              aria-pressed={isSelected}
                              className={cn(
                                "inline-flex h-7 items-center rounded-full border px-2.5 text-xs font-medium transition-colors",
                                isSelected ? meta.pillActive : meta.pillIdle
                              )}
                            >
                              {meta.label} ({count})
                            </button>
                          )
                        }
                      )}
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2Icon className="size-4" aria-hidden="true" />
                      No issues flagged
                    </span>
                  )}
                </div>
                {findings.length > 0 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1 px-2 text-xs text-muted-foreground"
                    onClick={handleCopy}
                  >
                    {copied ? (
                      <>
                        <CheckIcon className="size-3.5 text-emerald-600" />
                        Copied
                      </>
                    ) : (
                      <>
                        <CopyIcon className="size-3.5" />
                        Copy report
                      </>
                    )}
                  </Button>
                ) : null}
              </div>

              <p className="leading-relaxed text-foreground/90">
                {output.report.summary}
              </p>
            </div>

            {visibleFindings.length > 0 ? (
              <div className="space-y-2">
                {visibleFindings.map((item, index) => (
                  <FindingRow
                    key={`${item.severity}|${item.title}|${item.location}|${String(index)}`}
                    item={item}
                    editLinks={editLinks}
                  />
                ))}
              </div>
            ) : null}

            {passedChecks.length > 0 ? (
              <details className="rounded-md border border-dashed px-3 py-2">
                <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-400 [&::-webkit-details-marker]:hidden">
                  <CheckCircle2Icon
                    className="size-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    {passedChecks.length} automated{" "}
                    {passedChecks.length === 1 ? "check" : "checks"} passed
                  </span>
                </summary>
                <ul className="mt-2 grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
                  {passedChecks.map((check) => (
                    <li key={check} className="flex items-start gap-1.5">
                      <CheckIcon
                        className="mt-0.5 size-3 shrink-0 text-emerald-600 dark:text-emerald-400"
                        aria-hidden="true"
                      />
                      <span>{check}</span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}

            <p className="text-xs text-muted-foreground">
              {reviewedAt !== null ? `${formatDateTime(reviewedAt)} · ` : null}
              {displayModelName(output.model)} ·{" "}
              <a
                className="underline hover:text-foreground"
                href={requirementsUrl}
                target="_blank"
                rel="noreferrer"
              >
                WCA requirements
              </a>{" "}
              v{output.policyVersion}
            </p>
          </>
        ) : null}
      </div>
    </TaskIntegrationCardShell>
  )
}
