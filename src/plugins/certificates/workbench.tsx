import { Link } from "@tanstack/react-router"
import { useMutation, usePaginatedQuery } from "convex/react"
import {
  AwardIcon,
  CalendarClockIcon,
  CheckIcon,
  ExternalLinkIcon,
  FileDownIcon,
  LayoutGridIcon,
  Link2Icon,
  ListIcon,
  PackageCheckIcon,
  SearchIcon,
  SparklesIcon,
  XIcon,
} from "lucide-react"
import { useEffect, useState, type ReactNode } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { unknownErrorMessage } from "@/convex/integrations/errorPayload"
import { MAX_BATCH_SIZE } from "@/convex/plugins/certificates/constants"
import type { ProjectPageData } from "@/features/shared/page-data"
import { useConfiguredToday } from "@/hooks/use-configured-today"
import { formatDate } from "@/lib/format/dates"
import { cn } from "@/lib/utils"
import { format, parseISO } from "date-fns"
import { BatchDialog } from "./batch-dialog"
import {
  byDeadline,
  byStart,
  countdown,
  daysUntil,
  deadlineState,
  filters,
  hasCanvaDesign,
  isUnordered,
  matchesFilter,
  nextUnorderedCompetition,
  statusSummary,
  suggestedBatch,
  type BatchAction,
  type CompleteRow,
  type Filter,
  type Row,
  type ViewMode,
} from "./board"
import { CertificateDetails } from "./details"
import { LinkDesignDialog } from "./link-design-dialog"
import { PdfExportDialog } from "./pdf-export-dialog"
import { PlannedBatches } from "./planned-batches"
import { CertificatePreviewFrame } from "./preview-frame"
import { ProgressRail, StatusPill } from "./progress-rail"

const pageSize = 30
const VIEW_STORAGE_KEY = "si:certificates-workbench:view"

function hasSteps(row: Row): row is CompleteRow {
  return row.details !== null
}

function readStoredViewMode(): ViewMode {
  try {
    const value = window.localStorage.getItem(VIEW_STORAGE_KEY)
    return value === "table" ? "table" : "grid"
  } catch {
    return "grid"
  }
}

function OrderDeadlineBadge({
  details,
  today,
  onSetDate,
}: {
  details: CompleteRow["details"]
  today: string
  onSetDate?: () => void
}) {
  const state = deadlineState(details, today)
  if (state === "closed") {
    return details.orderStatus === "done" && details.purchase ? (
      <span className="inline-flex items-center gap-1 truncate text-xs text-emerald-700 dark:text-emerald-400">
        <PackageCheckIcon className="size-3.5 shrink-0" />
        <span className="truncate">{details.purchase.supplier}</span>
      </span>
    ) : (
      <span className="text-xs text-muted-foreground">Closed</span>
    )
  }
  if (state === "missing" || details.dueDate === null) {
    if (onSetDate) {
      return (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            onSetDate()
          }}
          className="-ml-1 inline-flex items-center gap-1 rounded px-1 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <CalendarClockIcon className="size-3.5 shrink-0" />
          Set order date
        </button>
      )
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <CalendarClockIcon className="size-3.5 shrink-0" />
        No order date
      </span>
    )
  }
  const label =
    details.dueDate === today
      ? "Order today"
      : `Order by ${format(parseISO(details.dueDate), "d MMM")}`
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium tabular-nums",
        state === "overdue"
          ? "text-destructive"
          : state === "soon"
            ? "text-amber-700 dark:text-amber-400"
            : "text-muted-foreground"
      )}
    >
      <CalendarClockIcon className="size-3.5 shrink-0" />
      {label}
    </span>
  )
}

function SelectionBar({
  rows,
  clear,
  begin,
  exportPdfs,
}: {
  rows: CompleteRow[]
  clear: () => void
  begin: (action: BatchAction) => void
  exportPdfs: (rows: CompleteRow[]) => void
}) {
  const canGenerate = rows.every((r) => r.details.canGenerate)
  const canPlan = rows.every((r) => r.details.canPlan)
  const canOrder = rows.every((r) => r.details.canOrder)
  const exportable = rows.filter(hasCanvaDesign)

  return (
    <div className="sticky bottom-3 z-20 mx-3 flex flex-wrap items-center gap-2 rounded-xl border border-primary/25 bg-card/95 px-3.5 py-2.5 shadow-lg backdrop-blur-md">
      <span
        className="mr-auto flex items-center gap-2 text-xs font-semibold tabular-nums"
        aria-live="polite"
      >
        <span className="grid size-5 place-items-center rounded-full bg-primary text-[11px] text-primary-foreground">
          {rows.length}
        </span>
        selected for batch
      </span>
      {canGenerate ? (
        <Button
          size="sm"
          onClick={() => {
            begin("generate")
          }}
        >
          <SparklesIcon />
          Generate
        </Button>
      ) : null}
      {exportable.length > 0 ? (
        <Button
          size="sm"
          variant={canOrder ? "outline" : "default"}
          onClick={() => {
            exportPdfs(exportable)
          }}
        >
          <FileDownIcon />
          Export PDF
          {exportable.length === 1 ? "" : `s (${String(exportable.length)})`}
        </Button>
      ) : null}
      {canPlan ? (
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            begin("plan")
          }}
        >
          Plan batch
        </Button>
      ) : null}
      {canOrder ? (
        <Button
          size="sm"
          onClick={() => {
            begin("order")
          }}
        >
          Record order
        </Button>
      ) : null}
      {!canGenerate && exportable.length === 0 && !canPlan && !canOrder ? (
        <span className="text-xs text-muted-foreground">
          Select rows with a common action.
        </span>
      ) : null}
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Clear selection"
        onClick={clear}
      >
        <XIcon />
      </Button>
    </div>
  )
}

function CardQuickAction({
  row,
  editable,
  onGenerate,
  onLink,
  onExportPdf,
  onConfirmShare,
  onRecordOrder,
}: {
  row: CompleteRow
  editable: boolean
  onGenerate: () => void
  onLink: () => void
  onExportPdf: () => void
  onConfirmShare: () => void
  onRecordOrder: () => void
}) {
  const d = row.details
  const canva = d.canva
  if (!editable) {
    return canva?.url != null ? (
      <Button size="xs" variant="ghost" asChild>
        <a
          href={canva.url}
          target="_blank"
          rel="noreferrer"
          onClick={(event) => {
            event.stopPropagation()
          }}
        >
          Open
          <ExternalLinkIcon />
        </a>
      </Button>
    ) : null
  }
  if (d.orderStatus === "done") {
    return canva?.url != null ? (
      <Button
        size="xs"
        variant="ghost"
        onClick={(event) => {
          event.stopPropagation()
          onExportPdf()
        }}
      >
        <FileDownIcon />
        PDF
      </Button>
    ) : null
  }
  if (canva?.status === "awaiting_manual_share") {
    return (
      <Button
        size="xs"
        onClick={(event) => {
          event.stopPropagation()
          onConfirmShare()
        }}
      >
        <CheckIcon />
        Shared
      </Button>
    )
  }
  if (d.canOrder) {
    return (
      <div className="flex items-center gap-1">
        {canva?.url != null ? (
          <Button
            size="xs"
            variant="outline"
            onClick={(event) => {
              event.stopPropagation()
              onExportPdf()
            }}
          >
            <FileDownIcon />
            PDF
          </Button>
        ) : null}
        <Button
          size="xs"
          onClick={(event) => {
            event.stopPropagation()
            onRecordOrder()
          }}
        >
          Order
        </Button>
      </div>
    )
  }
  if (canva?.url != null) {
    return (
      <Button
        size="xs"
        variant="outline"
        onClick={(event) => {
          event.stopPropagation()
          onExportPdf()
        }}
      >
        <FileDownIcon />
        PDF
      </Button>
    )
  }
  if (d.canGenerate || d.canLinkExisting) {
    return (
      <div className="flex items-center gap-1">
        {d.canLinkExisting ? (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={`Link existing Canva design for ${row.name}`}
            title="Link existing Canva design"
            onClick={(event) => {
              event.stopPropagation()
              onLink()
            }}
          >
            <Link2Icon />
          </Button>
        ) : null}
        {d.canGenerate ? (
          <Button
            size="xs"
            variant="outline"
            onClick={(event) => {
              event.stopPropagation()
              onGenerate()
            }}
          >
            <SparklesIcon />
            {canva?.status === "error" ? "Retry" : "Generate"}
          </Button>
        ) : null}
      </div>
    )
  }
  return null
}

export default function CertificateWorkbench({
  project,
  actions,
}: {
  project: ProjectPageData
  actions: ReactNode
}) {
  const today = useConfiguredToday()
  const share = useMutation(
    api.integrations.taskIntegrations.mutations.confirmManualStep
  )
  const { results, status, loadMore } = usePaginatedQuery(
    api.plugins.certificates.queries.list,
    { projectId: project._id },
    { initialNumItems: pageSize }
  )
  useEffect(() => {
    if (status === "CanLoadMore") loadMore(pageSize)
  }, [status, loadMore])

  const [view, setView] = useState<ViewMode>(readStoredViewMode)
  const [filter, setFilter] = useState<Filter>("All")
  const [search, setSearch] = useState("")
  const [checked, setChecked] = useState<Id<"tasks">[]>([])
  const [openState, setOpenState] = useState<{
    flowId: Id<"tasks">
    focusDate?: boolean
  }>()
  const open = openState?.flowId
  const [batch, setBatch] = useState<{
    action: BatchAction
    rows: CompleteRow[]
  }>()
  const [pdfRows, setPdfRows] = useState<CompleteRow[]>()
  const [linking, setLinking] = useState<CompleteRow>()

  function changeView(next: ViewMode) {
    setView(next)
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, next)
    } catch {
      // Ignore storage failures in private browsing.
    }
  }

  function confirmShare(row: CompleteRow) {
    const canva = row.details.canva
    if (!canva) return
    const integrationId = canva.id
    async function apply() {
      try {
        await share({
          id: integrationId,
          expectedStatus: "awaiting_manual_share",
          completedMessage: "Manual step confirmed.",
        })
        toast.success(`Marked ${row.name} design as shared`)
      } catch (caught) {
        toast.error(unknownErrorMessage(caught, { includeConvexError: true }))
      }
    }
    void apply()
  }

  const needle = search.trim().toLowerCase()
  const found = results.filter((row) =>
    [
      row.name,
      row.details?.purchase?.supplier,
      row.details?.purchase?.reference,
    ].some((value) => value?.toLowerCase().includes(needle) === true)
  )
  const visible = found
    .filter((row) => matchesFilter(row.details, filter, today))
    .sort(filter === "Attention" ? byDeadline : byStart)

  const selectable = (row: Row) => {
    const d = row.details
    return (
      project.canUpdate &&
      d?.canEdit === true &&
      (d.canOrder || d.canGenerate || d.canPlan || d.canva?.url != null)
    )
  }
  const selected = visible
    .filter(hasSteps)
    .filter((row) => selectable(row) && checked.includes(row.flowId))

  const nextUp = nextUnorderedCompetition(results)
  const nextUpDays = nextUp ? daysUntil(nextUp.start, today) : null
  const nextUpUrgency =
    nextUpDays !== null && nextUpDays < 0
      ? "overdue"
      : nextUpDays !== null && nextUpDays <= 14
        ? "soon"
        : "normal"
  const nextBatch = suggestedBatch(results)
  const unorderedCount = results.filter((r) => isUnordered(r.details)).length

  const detail = results.find((row) => row.flowId === open)
  const group = detail?.details?.purchase?.groupId
  const loading = status !== "Exhausted"

  function toggleRow(row: Row, next: boolean) {
    const ids = selected.map((item) => item.flowId)
    setChecked(
      next ? [...ids, row.flowId] : ids.filter((id) => id !== row.flowId)
    )
  }

  return (
    <Card className="@container/wb col-span-full gap-0 overflow-visible pb-0">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3 px-4 pb-3 @md/wb:px-5 @md/wb:pb-4">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary ring-1 ring-primary/15">
            <AwardIcon className="size-4.5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-heading text-base leading-tight font-semibold">
              Certificates
            </h2>
            <p className="truncate text-xs text-muted-foreground">
              {project.canUpdate
                ? "Artwork, print PDFs & batch orders"
                : "Read-only certificate queue"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 @sm/wb:order-last">
          <div
            role="group"
            aria-label="View mode"
            className="flex shrink-0 items-center rounded-lg border bg-muted/40 p-0.5"
          >
            <Button
              size="icon-xs"
              variant={view === "grid" ? "secondary" : "ghost"}
              aria-label="Gallery view"
              aria-pressed={view === "grid"}
              onClick={() => {
                changeView("grid")
              }}
            >
              <LayoutGridIcon />
            </Button>
            <Button
              size="icon-xs"
              variant={view === "table" ? "secondary" : "ghost"}
              aria-label="Table view"
              aria-pressed={view === "table"}
              onClick={() => {
                changeView("table")
              }}
            >
              <ListIcon />
            </Button>
          </div>
          {actions !== null ? (
            <>
              <span aria-hidden className="h-4 w-px bg-border" />
              {actions}
            </>
          ) : null}
        </div>
        <div className="relative w-full @sm/wb:w-48">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Search competitions and suppliers"
            placeholder="Search competitions…"
            className="h-8 pl-8 text-xs"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              setChecked([])
            }}
          />
        </div>
      </div>

      {/* Next Order Horizon banner */}
      {results.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 border-y bg-muted/20 px-4 py-3 @md/wb:px-5">
          {nextUp ? (
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <span
                className={cn(
                  "h-8 w-0.5 shrink-0 rounded-full",
                  nextUpUrgency === "overdue"
                    ? "bg-destructive"
                    : nextUpUrgency === "soon"
                      ? "bg-amber-500"
                      : "bg-muted-foreground/40"
                )}
              />
              <div className="grid min-w-0 gap-0.5">
                <span className="text-[10px] font-medium tracking-[0.06em] text-muted-foreground/75 uppercase">
                  Next unordered
                </span>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <button
                    type="button"
                    className="truncate text-left text-sm font-semibold hover:text-primary hover:underline"
                    onClick={() => {
                      if (hasSteps(nextUp))
                        setOpenState({ flowId: nextUp.flowId })
                    }}
                  >
                    {nextUp.name}
                  </button>
                  <span
                    className={cn(
                      "text-xs font-medium whitespace-nowrap tabular-nums",
                      nextUpUrgency === "overdue"
                        ? "text-destructive"
                        : nextUpUrgency === "soon"
                          ? "text-amber-700 dark:text-amber-400"
                          : "text-muted-foreground"
                    )}
                  >
                    {countdown(nextUp.start, today)}
                    {nextUp.start !== null
                      ? ` · ${formatDate(nextUp.start)}`
                      : ""}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-sm font-medium text-emerald-700 dark:text-emerald-400">
              <PackageCheckIcon className="size-4" />
              All active competitions ordered
            </div>
          )}

          {project.canUpdate && nextBatch.length > 0 ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setFilter("All")
                setSearch("")
                setChecked(nextBatch.map((row) => row.flowId))
              }}
            >
              Prepare batch
              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] leading-none font-semibold text-muted-foreground tabular-nums">
                {nextBatch.length}
              </span>
            </Button>
          ) : unorderedCount > 0 ? (
            <span className="text-xs text-muted-foreground tabular-nums">
              {unorderedCount} awaiting order
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Filter pills */}
      <div
        className="flex [scrollbar-width:none] items-center gap-1 overflow-x-auto border-b px-3 py-2 @md/wb:px-4 [&::-webkit-scrollbar]:hidden"
        aria-label="Filter competitions"
        role="group"
      >
        {filters.map((label) => {
          const count = found.filter((row) =>
            matchesFilter(row.details, label, today)
          ).length
          const active = filter === label
          return (
            <Button
              key={label}
              size="sm"
              variant="ghost"
              aria-pressed={active}
              className={cn(
                "h-7 shrink-0 gap-1.5 rounded-full px-2.5 text-xs whitespace-nowrap transition-colors",
                active
                  ? "bg-secondary text-foreground hover:bg-secondary/90"
                  : count === 0
                    ? "text-muted-foreground/55 hover:text-muted-foreground"
                    : "text-muted-foreground hover:text-foreground"
              )}
              onClick={() => {
                setFilter(label)
                setChecked([])
              }}
            >
              {label}
              <span
                className={cn(
                  "min-w-4 rounded-full px-1 py-px text-center text-[11px] leading-tight tabular-nums",
                  active
                    ? "bg-background/75 text-foreground"
                    : count === 0
                      ? "bg-transparent opacity-60"
                      : "bg-muted/70 text-foreground/75"
                )}
              >
                {count}
              </span>
            </Button>
          )
        })}
      </div>

      {!loading && filter === "All" && needle === "" ? (
        <PlannedBatches
          rows={visible.filter(hasSteps)}
          canUpdate={project.canUpdate}
          record={(rows) => {
            setBatch({ action: "order", rows })
          }}
          exportPdfs={(rows) => {
            setPdfRows(rows)
          }}
        />
      ) : null}

      {/* Main content */}
      {loading && visible.length === 0 ? (
        <div
          className="grid grid-cols-1 gap-4 p-4 @sm/wb:grid-cols-2 @md/wb:p-5"
          role="status"
        >
          <span className="sr-only">Loading competitions</span>
          {[0, 1].map((i) => (
            <div key={i} className="grid gap-2">
              <Skeleton className="aspect-[1.414/1] rounded-xl" />
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="grid justify-items-center gap-2 px-5 py-12 text-center">
          <div className="grid size-11 place-items-center rounded-full border border-dashed text-muted-foreground">
            <AwardIcon className="size-5" />
          </div>
          <p className="font-medium">
            {results.length
              ? "No matching competitions"
              : "No active certificate tasks"}
          </p>
          <p className="max-w-sm text-xs text-muted-foreground">
            {results.length
              ? "Try a different search term or switch back to All."
              : "Competitions using the Podium Certificates flow appear here automatically."}
          </p>
        </div>
      ) : view === "grid" ? (
        <div className="grid grid-cols-1 gap-4 p-4 @sm/wb:grid-cols-2 @md/wb:p-5">
          {visible.map((row) => {
            const d = row.details
            const isSelectable = selectable(row)
            const isChecked = isSelectable && checked.includes(row.flowId)
            const isNext = nextUp?.flowId === row.flowId
            const statusState = statusSummary(d)

            if (!d) {
              return (
                <Link
                  key={row.flowId}
                  to="/tasks/$id"
                  params={{ id: row.flowId }}
                  className="group/cert flex flex-col overflow-hidden rounded-xl border border-destructive/30 bg-card transition hover:border-destructive/60"
                >
                  <CertificatePreviewFrame name={row.name} details={null}>
                    <StatusPill
                      state={statusState}
                      className="absolute top-2.5 right-2.5"
                    />
                  </CertificatePreviewFrame>
                  <div className="grid gap-1 p-3.5">
                    <span className="truncate font-semibold">{row.name}</span>
                    <span className="text-xs text-destructive">
                      Check missing certificate steps ↗
                    </span>
                  </div>
                </Link>
              )
            }

            return (
              <article
                key={row.flowId}
                className={cn(
                  "group/cert flex flex-col overflow-hidden rounded-xl border bg-card transition-all",
                  isChecked
                    ? "border-primary ring-2 ring-primary/25"
                    : "hover:border-foreground/25 hover:shadow-sm"
                )}
              >
                <div className="relative">
                  <button
                    type="button"
                    className="block w-full text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
                    onClick={() => {
                      setOpenState({ flowId: row.flowId })
                    }}
                  >
                    <CertificatePreviewFrame
                      name={row.name}
                      details={d}
                      overlaySpace
                      className="rounded-t-[11px]"
                    />
                  </button>
                  {isSelectable ? (
                    <Checkbox
                      checked={isChecked}
                      aria-label={`Select ${row.name}`}
                      disabled={!isChecked && selected.length >= MAX_BATCH_SIZE}
                      onClick={(event) => {
                        event.stopPropagation()
                      }}
                      onCheckedChange={(next) => {
                        toggleRow(row, next === true)
                      }}
                      className="absolute top-2.5 left-2.5 z-10 size-4.5 rounded-[5px] bg-background/90 shadow-xs backdrop-blur-sm"
                    />
                  ) : null}
                  <div className="pointer-events-none absolute top-2.5 right-2.5 flex items-center gap-1.5">
                    {isNext ? (
                      <span
                        className={cn(
                          "inline-flex h-5 items-center rounded-full border px-2 text-[11px] leading-none font-medium whitespace-nowrap backdrop-blur-sm",
                          nextUpUrgency === "overdue"
                            ? "border-destructive/40 bg-destructive/15 text-destructive"
                            : nextUpUrgency === "soon"
                              ? "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                              : "border-foreground/20 bg-background/85 text-foreground"
                        )}
                      >
                        Next up
                      </span>
                    ) : null}
                    <StatusPill state={statusState} />
                  </div>
                  {d.canva?.url != null ? (
                    <span className="pointer-events-none absolute bottom-2 left-2.5 rounded bg-background/85 px-1.5 py-0.5 font-mono text-[10px] leading-none font-medium text-foreground/85 ring-1 ring-border/70 backdrop-blur-sm">
                      p.{String(d.pdfPage)}
                    </span>
                  ) : null}
                </div>

                <div className="flex flex-1 flex-col gap-3.5 px-3.5 pt-3.5 pb-3">
                  <button
                    type="button"
                    className="grid gap-1 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    onClick={() => {
                      setOpenState({ flowId: row.flowId })
                    }}
                  >
                    <span
                      className="truncate text-sm leading-snug font-semibold"
                      title={row.name}
                    >
                      {row.name}
                    </span>
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                      <span
                        className={cn(
                          "font-medium",
                          isUnordered(d) &&
                            (() => {
                              const days = daysUntil(row.start, today)
                              if (days !== null && days < 0)
                                return "text-destructive"
                              if (days !== null && days <= 14)
                                return "text-amber-700 dark:text-amber-400"
                              return ""
                            })()
                        )}
                      >
                        {countdown(row.start, today)}
                      </span>
                      {row.start !== null ? (
                        <>
                          <span
                            aria-hidden
                            className="text-muted-foreground/40"
                          >
                            ·
                          </span>
                          <span>{formatDate(row.start)}</span>
                        </>
                      ) : null}
                    </span>
                  </button>

                  <ProgressRail details={d} />
                </div>

                <div className="mt-auto flex items-center justify-between gap-2 rounded-b-[11px] border-t bg-muted/20 px-3.5 py-2.5">
                  <OrderDeadlineBadge
                    details={d}
                    today={today}
                    onSetDate={
                      project.canUpdate && d.canEdit
                        ? () => {
                            setOpenState({
                              flowId: row.flowId,
                              focusDate: true,
                            })
                          }
                        : undefined
                    }
                  />
                  <CardQuickAction
                    row={row}
                    editable={project.canUpdate && d.canEdit}
                    onGenerate={() => {
                      setBatch({ action: "generate", rows: [row] })
                    }}
                    onLink={() => {
                      setLinking(row)
                    }}
                    onExportPdf={() => {
                      setPdfRows([row])
                    }}
                    onConfirmShare={() => {
                      confirmShare(row)
                    }}
                    onRecordOrder={() => {
                      setBatch({ action: "order", rows: [row] })
                    }}
                  />
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <div className="divide-y overflow-hidden rounded-b-xl">
          <div
            aria-hidden
            className="hidden grid-cols-[1.25rem_minmax(0,1.2fr)_minmax(0,1fr)_auto] items-center gap-3 bg-muted/30 px-4 py-2 text-[11px] font-medium tracking-wide text-muted-foreground uppercase @md/wb:px-5 @xl/wb:grid"
          >
            <span />
            <span>Competition</span>
            <span>Progress</span>
            <span className="text-right">Status &amp; action</span>
          </div>
          {visible.map((row) => {
            const d = row.details
            const isSelectable = selectable(row)
            const isChecked = isSelectable && checked.includes(row.flowId)

            if (!d) {
              return (
                <div
                  key={row.flowId}
                  className="flex items-center gap-3 px-4 py-3 @md/wb:px-5"
                >
                  <span className="size-4 shrink-0" />
                  <Link
                    to="/tasks/$id"
                    params={{ id: row.flowId }}
                    className="flex flex-1 flex-wrap items-center justify-between gap-2 hover:underline"
                  >
                    <span className="font-medium">{row.name}</span>
                    <span className="text-xs text-destructive">
                      Check missing certificate steps ↗
                    </span>
                  </Link>
                </div>
              )
            }

            return (
              <div
                key={row.flowId}
                className={cn(
                  "grid grid-cols-[1.25rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-4 py-3 transition hover:bg-muted/25 @md/wb:px-5 @xl/wb:grid-cols-[1.25rem_minmax(0,1.2fr)_minmax(0,1fr)_auto]",
                  isChecked && "bg-primary/5"
                )}
              >
                {isSelectable ? (
                  <Checkbox
                    checked={isChecked}
                    aria-label={`Select ${row.name}`}
                    disabled={!isChecked && selected.length >= MAX_BATCH_SIZE}
                    onCheckedChange={(next) => {
                      toggleRow(row, next === true)
                    }}
                  />
                ) : (
                  <span className="size-4" />
                )}

                <button
                  type="button"
                  className="flex min-w-0 items-center gap-2.5 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  onClick={() => {
                    setOpenState({ flowId: row.flowId })
                  }}
                >
                  <CertificatePreviewFrame
                    name={row.name}
                    details={d}
                    compact
                  />
                  <span className="grid min-w-0 gap-0.5">
                    <span
                      className="truncate text-sm font-medium"
                      title={row.name}
                    >
                      {row.name}
                    </span>
                    <span className="truncate text-xs text-muted-foreground tabular-nums">
                      {countdown(row.start, today)}
                      {row.start !== null ? ` · ${formatDate(row.start)}` : ""}
                    </span>
                  </span>
                </button>

                <div className="col-start-2 @xl/wb:col-start-auto">
                  <ProgressRail details={d} compact />
                </div>

                <div className="col-start-2 flex flex-wrap items-center justify-between gap-2 @xl/wb:col-start-auto @xl/wb:flex-nowrap @xl/wb:justify-end">
                  <OrderDeadlineBadge
                    details={d}
                    today={today}
                    onSetDate={
                      project.canUpdate && d.canEdit
                        ? () => {
                            setOpenState({
                              flowId: row.flowId,
                              focusDate: true,
                            })
                          }
                        : undefined
                    }
                  />
                  <CardQuickAction
                    row={row}
                    editable={project.canUpdate && d.canEdit}
                    onGenerate={() => {
                      setBatch({ action: "generate", rows: [row] })
                    }}
                    onLink={() => {
                      setLinking(row)
                    }}
                    onExportPdf={() => {
                      setPdfRows([row])
                    }}
                    onConfirmShare={() => {
                      confirmShare(row)
                    }}
                    onRecordOrder={() => {
                      setBatch({ action: "order", rows: [row] })
                    }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      )}

      {selected.length > 0 ? (
        <div className="pb-3">
          <SelectionBar
            rows={selected}
            clear={() => {
              setChecked([])
            }}
            begin={(action) => {
              setBatch({ action, rows: selected })
            }}
            exportPdfs={(rows) => {
              setPdfRows(rows)
            }}
          />
        </div>
      ) : null}

      {loading && visible.length > 0 ? (
        <p
          className="border-t p-3 text-center text-xs text-muted-foreground"
          role="status"
        >
          Loading more competitions…
        </p>
      ) : null}

      {detail && hasSteps(detail) && !batch && !pdfRows && !linking ? (
        <CertificateDetails
          key={detail.flowId}
          projectId={project._id}
          row={detail}
          focusDate={openState?.focusDate === true}
          editable={project.canUpdate && detail.details.canEdit}
          companions={
            group !== undefined
              ? results
                  .filter(
                    (row) =>
                      row.flowId !== open &&
                      row.details?.purchase?.groupId === group
                  )
                  .map((row) => row.name)
              : []
          }
          close={() => {
            setOpenState(undefined)
          }}
          onAction={(action) => {
            setBatch({ action, rows: [detail] })
          }}
          onExportPdf={() => {
            setPdfRows([detail])
          }}
          onLinkDesign={() => {
            setLinking(detail)
          }}
        />
      ) : null}

      {pdfRows ? (
        <PdfExportDialog
          rows={pdfRows}
          project={project}
          close={() => {
            setPdfRows(undefined)
          }}
          onProceedToOrder={() => {
            const rowsToOrder = pdfRows
            setPdfRows(undefined)
            setBatch({ action: "order", rows: rowsToOrder })
          }}
        />
      ) : null}

      {linking && linking.details.canva ? (
        <LinkDesignDialog
          integrationId={linking.details.canva.id}
          competitionName={linking.name}
          close={() => {
            setLinking(undefined)
          }}
        />
      ) : null}

      {batch ? (
        <BatchDialog
          {...batch}
          project={project}
          close={(success) => {
            setBatch(undefined)
            if (success) {
              setOpenState(undefined)
              setChecked([])
            }
          }}
        />
      ) : null}
    </Card>
  )
}
