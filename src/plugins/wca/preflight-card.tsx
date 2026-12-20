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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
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
type FindingFilter = Severity | "all"

const SEVERITIES: readonly Severity[] = ["error", "warning", "manual"]

const SEVERITY_META = {
  error: {
    label: "Errors",
    actionLabel: "Fix",
    icon: AlertCircleIcon,
    dotClass: "bg-destructive",
    iconClass: "text-destructive",
  },
  warning: {
    label: "Warnings",
    actionLabel: "Fix",
    icon: AlertTriangleIcon,
    dotClass: "bg-amber-500 dark:bg-amber-400",
    iconClass: "text-amber-600 dark:text-amber-400",
  },
  manual: {
    label: "Manual checks",
    actionLabel: "Verify",
    icon: EyeIcon,
    dotClass: "bg-muted-foreground/60",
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

function isFindingFilter(value: string): value is FindingFilter {
  return (
    value === "all" ||
    value === "error" ||
    value === "warning" ||
    value === "manual"
  )
}

function findingKey(item: StoredPreflightFinding, index: number): string {
  return `${item.severity}|${item.title}|${item.location}|${String(index)}`
}

function formatReportAsMarkdown(
  competitionId: string,
  summary: string,
  findings: readonly StoredPreflightFinding[]
): string {
  const lines = [`**Preflight checks — ${competitionId}**`, "", summary]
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
  const metadataParts = [
    item.location,
    item.category !== undefined ? CATEGORY_LABELS[item.category] : null,
    item.source === "auto" ? "Auto" : null,
  ].filter((part): part is string => part !== null && part !== "")

  return (
    <AccordionItem value={itemKey}>
      <AccordionTrigger className="items-start gap-3 rounded-none px-3.5 py-2.5 transition-colors hover:bg-muted/40 hover:no-underline **:data-[slot=accordion-trigger-icon]:mt-0.5">
        <Icon className={cn("mt-0.5 size-4 shrink-0", meta.iconClass)} />
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-sm leading-snug font-medium text-foreground">
            {item.title}
          </p>
          {metadataParts.length > 0 ? (
            <p className="text-xs leading-relaxed font-normal text-muted-foreground">
              {metadataParts.join(" · ")}
            </p>
          ) : null}
        </div>
      </AccordionTrigger>
      <AccordionContent className="space-y-3 pr-4 pb-3.5 pl-10.5 text-sm [&_a]:no-underline [&_p:not(:last-child)]:mb-0">
        <p className="leading-relaxed text-muted-foreground">{item.evidence}</p>
        <div className="flex flex-col gap-2 border-l-2 border-border pl-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0 space-y-0.5">
            <p className="text-xs font-medium text-muted-foreground">
              {meta.actionLabel}
            </p>
            <p className="leading-snug text-foreground">
              {item.recommendation}
            </p>
          </div>
          {directLink !== undefined ? (
            <Button
              asChild
              variant="outline"
              size="xs"
              className="shrink-0 self-start"
            >
              <a href={directLink.href} target="_blank" rel="noreferrer">
                Edit {directLink.label}
                <ExternalLinkIcon />
              </a>
            </Button>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground/80">{item.reference}</p>
      </AccordionContent>
    </AccordionItem>
  )
}

function PreflightReportBody({
  output,
  editLinks,
  dimmed,
}: {
  output: StoredPreflightOutput
  editLinks: readonly WcaEditLink[]
  dimmed: boolean
}) {
  const findings = output.report.findings
  const passedChecks = output.report.passedChecks ?? []
  const keyedFindings = findings.map((item, index) => ({
    key: findingKey(item, index),
    item,
  }))
  const [filter, setFilter] = useState<FindingFilter>("all")
  const [openItems, setOpenItems] = useState<string[]>(() =>
    findings.length <= 3
      ? keyedFindings.map((entry) => entry.key)
      : keyedFindings
          .filter((entry) => entry.item.severity === "error")
          .map((entry) => entry.key)
  )
  const [copied, setCopied] = useState(false)

  const counts: Record<Severity, number> = {
    error: findings.filter((item) => item.severity === "error").length,
    warning: findings.filter((item) => item.severity === "warning").length,
    manual: findings.filter((item) => item.severity === "manual").length,
  }
  const activeFilter: FindingFilter =
    filter !== "all" && counts[filter] === 0 ? "all" : filter
  const visibleFindings =
    activeFilter === "all"
      ? keyedFindings
      : keyedFindings.filter((entry) => entry.item.severity === activeFilter)
  const visibleKeys = visibleFindings.map((entry) => entry.key)
  const allVisibleOpen =
    visibleKeys.length > 0 &&
    visibleKeys.every((key) => openItems.includes(key))

  function handleToggleAll() {
    if (allVisibleOpen) {
      const visibleSet = new Set(visibleKeys)
      setOpenItems((prev) => prev.filter((key) => !visibleSet.has(key)))
    } else {
      setOpenItems((prev) => Array.from(new Set([...prev, ...visibleKeys])))
    }
  }

  function handleCopy() {
    const text = formatReportAsMarkdown(
      output.competitionId,
      output.report.summary,
      findings
    )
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

  return (
    <div className={cn("space-y-4 transition-opacity", dimmed && "opacity-60")}>
      <p className="leading-relaxed text-foreground/90">
        {output.report.summary}
      </p>

      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b">
          {findings.length > 0 ? (
            <Tabs
              value={activeFilter}
              onValueChange={(value) => {
                if (isFindingFilter(value)) setFilter(value)
              }}
              className="gap-0"
            >
              <TabsList
                variant="line"
                className="h-8 gap-2 p-0 group-data-horizontal/tabs:h-8"
              >
                <TabsTrigger
                  value="all"
                  className="flex-none px-2 text-xs tabular-nums group-data-horizontal/tabs:after:bottom-[-1px]"
                >
                  All ({findings.length})
                </TabsTrigger>
                {SEVERITIES.map((severity) => {
                  const count = counts[severity]
                  if (count === 0) return null
                  const meta = SEVERITY_META[severity]
                  return (
                    <TabsTrigger
                      key={severity}
                      value={severity}
                      className="flex-none gap-1.5 px-2 text-xs tabular-nums group-data-horizontal/tabs:after:bottom-[-1px]"
                    >
                      <span
                        className={cn("size-1.5 rounded-full", meta.dotClass)}
                      />
                      {meta.label} ({count})
                    </TabsTrigger>
                  )
                })}
              </TabsList>
            </Tabs>
          ) : (
            <span className="inline-flex h-8 items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <CheckCircle2Icon className="size-4" />
              No issues flagged
            </span>
          )}
          {findings.length > 0 ? (
            <div className="mb-1 flex items-center gap-1">
              {visibleFindings.length > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="text-muted-foreground"
                  onClick={handleToggleAll}
                >
                  {allVisibleOpen ? "Collapse all" : "Expand all"}
                </Button>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="text-muted-foreground"
                onClick={handleCopy}
              >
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
            </div>
          ) : null}
        </div>

        {visibleFindings.length > 0 ? (
          <Accordion
            type="multiple"
            value={openItems}
            onValueChange={setOpenItems}
            className="divide-y overflow-hidden rounded-lg border"
          >
            {visibleFindings.map(({ key, item }) => (
              <FindingRow
                key={key}
                itemKey={key}
                item={item}
                editLinks={editLinks}
              />
            ))}
          </Accordion>
        ) : null}
      </div>

      {passedChecks.length > 0 ? (
        <Collapsible className="rounded-lg border px-3.5 py-2.5">
          <CollapsibleTrigger className="group flex w-full cursor-pointer items-center gap-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground">
            <CheckCircle2Icon className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span className="flex-1 text-left tabular-nums">
              {passedChecks.length} automated{" "}
              {passedChecks.length === 1 ? "check" : "checks"} passed
            </span>
            <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground/70 transition-transform group-data-[state=open]:rotate-180" />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="mt-2.5 grid gap-1.5 border-t pt-2.5 text-xs text-muted-foreground sm:grid-cols-2">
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

      <p className="text-xs text-muted-foreground">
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
  )
}

export function PreflightCard({ row }: { row: TaskIntegrationCardRow }) {
  const setup = useQuery(api.plugins.wca.preflightStatus.forTask, {
    taskId: row.taskId,
  })

  const output = row.output?.kind === "wca_preflight" ? row.output : null
  const editLinks = wcaEditLinks(setup?.competitionUrl)
  const reviewedAt = output?.reviewedAt ?? row.lastRunAt
  const outdated =
    setup !== undefined &&
    output !== null &&
    output.competitionId !== setup.competitionId
  const hasFindings =
    output?.report.findings.some(
      (item) => item.severity === "error" || item.severity === "warning"
    ) === true
  const isCompletedReport = row.status === "completed" && output !== null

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
    >
      {({ actions, status }) => {
        const isRunning = status === "running"
        const runButton = (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={
              setup?.configured !== true ||
              setup.competitionId === null ||
              isRunning ||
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
            {isRunning ? (
              <>
                <Spinner className="size-3.5" />
                Checking…
              </>
            ) : output ? (
              "Run again"
            ) : (
              "Run checks"
            )}
          </Button>
        )

        return (
          <div className="space-y-4 text-sm wrap-anywhere">
            {setup?.competitionId === null ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-muted-foreground">
                  Link a WCA competition before running checks.
                </p>
                {runButton}
              </div>
            ) : setup !== undefined ? (
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b pb-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                    {setup.competitionUrl !== null &&
                    setup.competitionUrl !== "" ? (
                      <a
                        href={setup.competitionUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-foreground hover:underline"
                      >
                        {setup.competitionId}
                        <ExternalLinkIcon className="size-3 text-muted-foreground" />
                      </a>
                    ) : (
                      <span className="font-medium text-foreground">
                        {setup.competitionId}
                      </span>
                    )}
                    {!outdated && output !== null && reviewedAt !== null ? (
                      <>
                        <span className="text-muted-foreground/50">·</span>
                        <span className="text-xs text-muted-foreground">
                          {formatDateTime(reviewedAt)}
                        </span>
                      </>
                    ) : null}
                  </div>
                  {editLinks.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <span>Edit on WCA:</span>
                      {editLinks.map((link, index) => (
                        <span
                          key={link.label}
                          className="inline-flex items-center gap-2"
                        >
                          {index > 0 ? (
                            <span className="text-border">·</span>
                          ) : null}
                          <a
                            className="transition-colors hover:text-foreground hover:underline"
                            href={link.href}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {link.label}
                          </a>
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
                {runButton}
              </div>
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
                  Checking competition… This can take a few minutes. You can
                  close this page and return later.
                </AlertDescription>
              </Alert>
            ) : null}

            {outdated ? (
              <p className="text-muted-foreground">
                The last report was for {output.competitionId}. Run checks on
                the current competition to get a new report.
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
                <PreflightReportBody
                  key={`${output.competitionId}:${String(reviewedAt ?? "")}`}
                  output={output}
                  editLinks={editLinks}
                  dimmed={isRunning}
                />
              </>
            ) : null}
          </div>
        )
      }}
    </TaskIntegrationCardShell>
  )
}
