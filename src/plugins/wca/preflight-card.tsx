import { useQuery } from "convex/react"
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  ArrowRightIcon,
  CheckCircle2Icon,
  CheckIcon,
  ChevronDownIcon,
  ClipboardCheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  EyeIcon,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { Spinner } from "@/components/ui/spinner"
import { api } from "@/convex/_generated/api"
import type { TaskIntegrationOutput } from "@/convex/integrations/taskIntegrations/validators"
import { requirementsUrl } from "@/convex/plugins/wca/preflightReport"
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

const SEVERITIES: readonly Severity[] = ["error", "warning", "manual"]

const SEVERITY_META = {
  error: {
    label: "Errors",
    icon: AlertCircleIcon,
    iconClass: "text-destructive",
  },
  warning: {
    label: "Warnings",
    icon: AlertTriangleIcon,
    iconClass: "text-amber-600 dark:text-amber-400",
  },
  manual: {
    label: "Manual checks",
    icon: EyeIcon,
    iconClass: "text-muted-foreground",
  },
} as const

const MODEL_LABELS: Record<string, string> = {
  "gemini-helium": "Gemini Helium",
}

function displayModelName(model: string): string {
  return MODEL_LABELS[model] ?? model
}

function findingKey(item: StoredPreflightFinding, index: number): string {
  return `${item.severity}|${item.title}|${item.location}|${String(index)}`
}

function specificTabLocation(item: StoredPreflightFinding): string | null {
  if (item.wcaArea !== "tabs") return null
  const trimmed = item.location.trim()
  if (trimmed === "" || /^tabs?$/i.test(trimmed)) return null
  return trimmed
}

function formatReportAsMarkdown(
  competitionLabel: string,
  summary: string,
  findings: readonly StoredPreflightFinding[]
): string {
  const lines = [`**Preflight checks — ${competitionLabel}**`, "", summary]
  for (const severity of SEVERITIES) {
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

function editLinkLabel(
  directLink: WcaEditLink,
  item: StoredPreflightFinding
): { label: string; extraLocation: string | null } {
  const tabLocation = specificTabLocation(item)
  if (tabLocation === null) {
    return { label: `Edit ${directLink.label}`, extraLocation: null }
  }
  if (tabLocation.length <= 32 && !tabLocation.includes(",")) {
    return { label: `Edit ${tabLocation}`, extraLocation: null }
  }
  return { label: `Edit ${directLink.label}`, extraLocation: tabLocation }
}

function FindingRow({
  itemKey,
  item,
  editLinks,
}: {
  itemKey: string
  item: StoredPreflightFinding
  editLinks: readonly WcaEditLink[]
}) {
  const meta = SEVERITY_META[item.severity]
  const Icon = meta.icon
  const directLink = wcaEditLinkForArea(editLinks, item.wcaArea)
  const linkInfo =
    directLink !== undefined ? editLinkLabel(directLink, item) : null
  const fallbackTabLocation =
    directLink === undefined ? specificTabLocation(item) : null

  return (
    <AccordionItem value={itemKey}>
      <AccordionTrigger className="items-center gap-3 rounded-none py-3 transition-colors hover:no-underline **:data-[slot=accordion-trigger-icon]:mt-0">
        <Icon className={cn("size-4 shrink-0", meta.iconClass)} />
        <span className="min-w-0 flex-1 text-sm leading-snug font-medium text-foreground">
          {item.title}
        </span>
      </AccordionTrigger>
      <AccordionContent className="pt-0 pb-4 pl-7 [&_a]:no-underline [&_p:not(:last-child)]:mb-0">
        <div className="flex flex-col gap-3 text-sm">
          <p className="leading-relaxed text-muted-foreground">
            {item.evidence}
          </p>
          <div className="flex items-start gap-2 text-foreground">
            <ArrowRightIcon className="mt-1 size-3.5 shrink-0 text-muted-foreground" />
            <p className="leading-relaxed">{item.recommendation}</p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pt-0.5">
            {directLink !== undefined && linkInfo !== null ? (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <a
                  href={directLink.href}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex shrink-0 items-center gap-1 font-medium text-foreground/90 transition-colors hover:text-foreground hover:underline!"
                >
                  {linkInfo.label}
                  <ExternalLinkIcon className="size-3 text-muted-foreground" />
                </a>
                {linkInfo.extraLocation !== null ? (
                  <>
                    <span className="text-muted-foreground/50">·</span>
                    <span className="text-muted-foreground">
                      {linkInfo.extraLocation}
                    </span>
                  </>
                ) : null}
              </div>
            ) : fallbackTabLocation !== null ? (
              <span className="text-xs text-muted-foreground">
                {fallbackTabLocation}
              </span>
            ) : (
              <span />
            )}
            <span className="text-xs text-muted-foreground/70">
              {item.reference}
            </span>
          </div>
        </div>
      </AccordionContent>
    </AccordionItem>
  )
}

export function PreflightCard({ row }: { row: TaskIntegrationCardRow }) {
  const setup = useQuery(api.plugins.wca.preflightStatus.forTask, {
    taskId: row.taskId,
  })
  const [openState, setOpenState] = useState<{
    reportKey: string
    keys: string[]
  } | null>(null)
  const [copied, setCopied] = useState(false)

  const output = row.output?.kind === "wca_preflight" ? row.output : null
  const editLinks = wcaEditLinks(setup?.competitionUrl)
  const reviewedAt = output?.reviewedAt ?? row.lastRunAt
  const outdated =
    setup !== undefined &&
    output !== null &&
    output.competitionId !== setup.competitionId
  const isCompletedReport = row.status === "completed" && output !== null
  const isRunning = row.status === "running"
  const competitionLabel =
    setup?.competitionName !== null &&
    setup?.competitionName !== undefined &&
    setup.competitionName.trim() !== ""
      ? setup.competitionName
      : (setup?.competitionId ?? output?.competitionId ?? "")

  const findings = output?.report.findings ?? []
  const passedChecks = output?.report.passedChecks ?? []
  const hasFindings = findings.some(
    (item) => item.severity === "error" || item.severity === "warning"
  )
  const keyedFindings = findings.map((item, index) => ({
    key: findingKey(item, index),
    item,
  }))
  const groupedFindings = SEVERITIES.map((severity) => ({
    severity,
    entries: keyedFindings.filter((entry) => entry.item.severity === severity),
  })).filter((group) => group.entries.length > 0)
  const reportKey =
    output !== null ? `${output.competitionId}:${String(reviewedAt ?? "")}` : ""
  const defaultOpenKeys =
    findings.length <= 3
      ? keyedFindings.map((entry) => entry.key)
      : keyedFindings
          .filter((entry) => entry.item.severity === "error")
          .map((entry) => entry.key)
  const openItems =
    openState?.reportKey === reportKey ? openState.keys : defaultOpenKeys
  const allKeys = keyedFindings.map((entry) => entry.key)
  const allOpen =
    allKeys.length > 0 && allKeys.every((key) => openItems.includes(key))

  function handleCopy() {
    if (output === null) return
    const label =
      competitionLabel !== "" ? competitionLabel : output.competitionId
    const text = formatReportAsMarkdown(label, output.report.summary, findings)
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(true)
        window.setTimeout(() => {
          setCopied(false)
        }, 2000)
      })
      .catch(() => {
        toast.error("Could not copy report.")
      })
  }

  function handleToggleAll() {
    setOpenState({
      reportKey,
      keys: allOpen ? [] : allKeys,
    })
  }

  return (
    <TaskIntegrationCardShell
      icon={<ClipboardCheckIcon className="size-4 text-muted-foreground" />}
      row={row}
      statusLabel={
        isCompletedReport
          ? outdated
            ? "Link changed"
            : "Report ready"
          : undefined
      }
      statusVariant={
        isCompletedReport
          ? outdated || hasFindings
            ? "outline"
            : "default"
          : undefined
      }
      actions={({ actions, status }) => (
        <>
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
            {status === "running" ? (
              <>
                <Spinner className="size-3.5" />
                Checking competition…
              </>
            ) : output ? (
              "Run again"
            ) : (
              "Run checks"
            )}
          </Button>
          {!outdated && output !== null && findings.length > 0 ? (
            <>
              <Button type="button" variant="outline" onClick={handleCopy}>
                {copied ? (
                  <>
                    <CheckIcon className="text-emerald-600 dark:text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <CopyIcon />
                    Copy report
                  </>
                )}
              </Button>
              {findings.length > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="ml-auto text-muted-foreground"
                  onClick={handleToggleAll}
                >
                  {allOpen ? "Collapse all" : "Expand all"}
                </Button>
              ) : null}
            </>
          ) : null}
        </>
      )}
    >
      <div className="space-y-4 text-sm wrap-anywhere">
        {setup?.competitionId === null ? (
          <p className="text-muted-foreground">
            Link a WCA competition before running checks.
          </p>
        ) : null}

        {setup?.configured === false ? (
          <p className="text-muted-foreground">
            Ask an administrator to configure the Gemini API key in Convex.
          </p>
        ) : null}

        {isRunning ? (
          <Alert>
            <Spinner />
            <AlertDescription>
              Checking competition… This can take a few minutes. You can close
              this page and return later.
            </AlertDescription>
          </Alert>
        ) : null}

        {outdated ? (
          <p className="text-muted-foreground">
            The last report was for {output.competitionId}. Run checks on the
            current competition to get a new report.
          </p>
        ) : output !== null && setup !== undefined ? (
          <>
            {row.status !== "completed" ? (
              <Alert>
                <AlertDescription>
                  Showing the previous successful review.
                </AlertDescription>
              </Alert>
            ) : null}

            <div
              className={cn(
                "space-y-4 transition-opacity",
                isRunning && "opacity-60"
              )}
            >
              <div className="space-y-1.5">
                {setup.competitionUrl !== null &&
                setup.competitionUrl !== "" ? (
                  <a
                    href={setup.competitionUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-base font-semibold text-foreground hover:underline"
                  >
                    {competitionLabel}
                    <ExternalLinkIcon className="size-3.5 text-muted-foreground" />
                  </a>
                ) : (
                  <p className="text-base font-semibold text-foreground">
                    {competitionLabel}
                  </p>
                )}
                <p className="leading-relaxed text-muted-foreground">
                  {output.report.summary}
                </p>
              </div>

              {groupedFindings.length > 0 ? (
                <div className="space-y-4">
                  {groupedFindings.map(({ severity, entries }) => {
                    const groupKeys = new Set(entries.map((entry) => entry.key))
                    return (
                      <div key={severity} className="space-y-1">
                        {groupedFindings.length > 1 ? (
                          <p className="text-xs font-medium text-muted-foreground">
                            {SEVERITY_META[severity].label}
                          </p>
                        ) : null}
                        <Accordion
                          type="multiple"
                          value={openItems.filter((key) => groupKeys.has(key))}
                          onValueChange={(keys) => {
                            setOpenState({
                              reportKey,
                              keys: [
                                ...openItems.filter(
                                  (key) => !groupKeys.has(key)
                                ),
                                ...keys,
                              ],
                            })
                          }}
                          className="border-t"
                        >
                          {entries.map(({ key, item }) => (
                            <FindingRow
                              key={key}
                              itemKey={key}
                              item={item}
                              editLinks={editLinks}
                            />
                          ))}
                        </Accordion>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="flex items-center gap-2 border-t pt-3 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2Icon className="size-4" />
                  No issues flagged
                </div>
              )}

              {passedChecks.length > 0 ? (
                <Collapsible className="border-t pt-3">
                  <CollapsibleTrigger className="group flex w-full cursor-pointer items-center gap-3 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground">
                    <CheckCircle2Icon className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span className="flex-1 text-left tabular-nums">
                      {passedChecks.length} automated{" "}
                      {passedChecks.length === 1 ? "check" : "checks"} passed
                    </span>
                    <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground/70 transition-transform group-data-[state=open]:rotate-180" />
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <ul className="mt-2.5 grid gap-1.5 pl-7 text-xs text-muted-foreground sm:grid-cols-2">
                      {passedChecks.map((check) => (
                        <li key={check} className="flex items-start gap-1.5">
                          <CheckIcon className="mt-0.5 size-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          <span>{check}</span>
                        </li>
                      ))}
                    </ul>
                  </CollapsibleContent>
                </Collapsible>
              ) : null}

              <p className="border-t pt-3 text-xs text-muted-foreground">
                {reviewedAt !== null
                  ? `${formatDateTime(reviewedAt)} · `
                  : null}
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
            </div>
          </>
        ) : null}
      </div>
    </TaskIntegrationCardShell>
  )
}
