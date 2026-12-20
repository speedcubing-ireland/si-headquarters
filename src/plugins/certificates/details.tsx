import { Link } from "@tanstack/react-router"
import { useAction, useMutation } from "convex/react"
import {
  ArrowUpRightIcon,
  CalendarIcon,
  CheckIcon,
  ExternalLinkIcon,
  FileDownIcon,
  LayersIcon,
  Link2Icon,
  MinusIcon,
  PackageCheckIcon,
  PlayIcon,
  PlusIcon,
  SparklesIcon,
} from "lucide-react"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { unknownErrorMessage } from "@/convex/integrations/errorPayload"
import { formatDate, formatDateTime } from "@/lib/format/dates"
import { cn } from "@/lib/utils"
import {
  approvalLabel,
  pdfPresetLabel,
  statusSummary,
  target,
  type BatchAction,
  type CompleteRow,
} from "./board"
import { CertificatePreviewFrame } from "./preview-frame"
import { ProgressRail, StatusPill } from "./progress-rail"

interface DesignPage {
  pageNumber: number
  thumbnailUrl: string | null
}

interface Props {
  projectId: Id<"projects">
  row: CompleteRow
  editable: boolean
  focusDate?: boolean
  onAction: (action: BatchAction) => void
  onExportPdf: () => void
  onLinkDesign: () => void
  close: () => void
  companions: string[]
}

export function CertificateDetails({
  projectId,
  row,
  editable,
  focusDate = false,
  onAction,
  onExportPdf,
  onLinkDesign,
  close,
  companions,
}: Props) {
  const d = row.details
  const approve = useMutation(api.tasks.reviews.mutations.approveReviewer)
  const setStatus = useMutation(api.tasks.mutations.setTaskStatus)
  const share = useMutation(
    api.integrations.taskIntegrations.mutations.confirmManualStep
  )
  const setDueDate = useMutation(api.tasks.mutations.setTaskDueDate)
  const setPdfPage = useMutation(api.plugins.certificates.mutations.setPdfPage)
  const getPages = useAction(api.plugins.canva.exports.getDesignPages)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [draftDate, setDraftDate] = useState<string>()
  const [pages, setPages] = useState<DesignPage[] | null>(null)
  const [pagesMissingScope, setPagesMissingScope] = useState(false)
  const [draftPage, setDraftPage] = useState<number>()
  const due = draftDate ?? d.dueDate ?? ""
  const dateDirty = due !== (d.dueDate ?? "")
  const canva = d.canva
  const canvaId = canva?.id
  const canvaUrl = canva?.url ?? null
  const activePage = draftPage ?? d.pdfPage
  const pageCount = pages !== null && pages.length > 0 ? pages.length : null
  const activePageThumb =
    pages?.find((p) => p.pageNumber === activePage)?.thumbnailUrl ?? null

  useEffect(() => {
    if (canvaId === undefined || canvaUrl === null) return
    let active = true
    void getPages({ id: canvaId })
      .then((res) => {
        if (!active) return
        if (res.success) {
          setPages(res.pages)
          setPagesMissingScope(false)
        } else if (res.missingScope) {
          setPagesMissingScope(true)
        }
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [canvaId, canvaUrl, getPages])

  function commitPage(next: number) {
    const clamped = Math.max(
      1,
      Math.min(pageCount ?? 200, Math.round(next) || 1)
    )
    setDraftPage(clamped)
    if (editable && clamped !== d.pdfPage) {
      save(async () => {
        await setPdfPage({
          projectId,
          item: target(row),
          pageNumber: clamped,
        })
        setDraftPage(undefined)
      })
    }
  }

  function save(operation: () => Promise<null> | Promise<void>) {
    async function apply() {
      setPending(true)
      setError(null)
      try {
        await operation()
      } catch (caught) {
        setError(unknownErrorMessage(caught, { includeConvexError: true }))
      } finally {
        setPending(false)
      }
    }
    void apply()
  }

  const submit = d.submitStatus
  const submitted =
    d.designStatus === "awaiting-review" || d.designStatus === "done"
  const approvalText = approvalLabel(d)

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent className="max-h-[90dvh] gap-0 overflow-auto p-0 sm:max-w-3xl">
        <DialogHeader className="gap-1.5 border-b px-5 py-4 pr-12">
          <div className="flex flex-wrap items-center gap-2.5">
            <DialogTitle className="text-lg leading-tight wrap-anywhere">
              {row.name}
            </DialogTitle>
            <StatusPill state={statusSummary(d)} />
          </div>
          <DialogDescription className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1 tabular-nums">
              <CalendarIcon className="size-3" />
              {row.start !== null ? formatDate(row.start) : "Date TBC"}
            </span>
            <span aria-hidden className="text-muted-foreground/40">
              ·
            </span>
            <Link
              className="inline-flex items-center gap-0.5 text-muted-foreground transition-colors hover:text-foreground hover:underline"
              to="/competitions/$id"
              params={{ id: row.competitionId }}
            >
              Competition
              <ArrowUpRightIcon className="size-3 opacity-70" />
            </Link>
            <span aria-hidden className="text-muted-foreground/40">
              ·
            </span>
            <Link
              className="inline-flex items-center gap-0.5 text-muted-foreground transition-colors hover:text-foreground hover:underline"
              to="/tasks/$id"
              params={{ id: row.flowId }}
            >
              Certificate flow
              <ArrowUpRightIcon className="size-3 opacity-70" />
            </Link>
          </DialogDescription>
        </DialogHeader>

        <div className="grid md:grid-cols-[1.08fr_1fr] md:divide-x">
          {/* Left column: Visual preview & artwork actions */}
          <div className="flex flex-col gap-4 p-5">
            <CertificatePreviewFrame
              name={row.name}
              details={d}
              pageNumber={activePage}
              overrideThumbnailUrl={activePageThumb}
              className="overflow-hidden rounded-lg border shadow-xs"
            />
            <ProgressRail details={d} />

            {canva?.url != null ? (
              <div className="mt-auto grid gap-3 rounded-lg border bg-muted/25 p-3">
                {/* Page picker for multi-version Canva designs */}
                <div className="grid gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold">
                      Certificate page
                      {pageCount !== null ? (
                        <span className="ml-1 font-normal text-muted-foreground tabular-nums">
                          {String(activePage)} of {String(pageCount)}
                        </span>
                      ) : null}
                    </span>
                    {editable ? (
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-xs"
                          aria-label="Previous page"
                          disabled={activePage <= 1 || pending}
                          onClick={() => {
                            commitPage(activePage - 1)
                          }}
                        >
                          <MinusIcon />
                        </Button>
                        <Input
                          type="number"
                          min={1}
                          max={pageCount ?? 200}
                          value={activePage}
                          disabled={pending}
                          aria-label="Certificate page number"
                          className="h-6 w-12 px-1 text-center text-xs tabular-nums"
                          onChange={(event) => {
                            const parsed = Number.parseInt(
                              event.target.value,
                              10
                            )
                            if (Number.isFinite(parsed) && parsed >= 1) {
                              setDraftPage(Math.min(pageCount ?? 200, parsed))
                            }
                          }}
                          onBlur={() => {
                            commitPage(activePage)
                          }}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-xs"
                          aria-label="Next page"
                          disabled={
                            (pageCount !== null && activePage >= pageCount) ||
                            pending
                          }
                          onClick={() => {
                            commitPage(activePage + 1)
                          }}
                        >
                          <PlusIcon />
                        </Button>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        p.{String(activePage)}
                      </span>
                    )}
                  </div>

                  {pages !== null && pages.length > 1 ? (
                    <div
                      className="flex [scrollbar-width:thin] gap-1.5 overflow-x-auto pb-0.5"
                      role="listbox"
                      aria-label="Choose Canva page version"
                    >
                      {pages.map((page) => {
                        const selected = page.pageNumber === activePage
                        return (
                          <button
                            key={page.pageNumber}
                            type="button"
                            role="option"
                            aria-selected={selected}
                            disabled={!editable || pending}
                            onClick={() => {
                              commitPage(page.pageNumber)
                            }}
                            className={cn(
                              "relative aspect-[1.414/1] w-16 shrink-0 overflow-hidden rounded border bg-background transition",
                              selected
                                ? "border-primary ring-2 ring-primary/30"
                                : "opacity-70 hover:border-foreground/40 hover:opacity-100"
                            )}
                          >
                            {page.thumbnailUrl !== null ? (
                              <img
                                src={page.thumbnailUrl}
                                alt={`Page ${String(page.pageNumber)}`}
                                className="size-full object-cover"
                              />
                            ) : (
                              <span className="grid size-full place-items-center text-[10px] text-muted-foreground">
                                p.{String(page.pageNumber)}
                              </span>
                            )}
                            <span
                              className={cn(
                                "absolute right-1 bottom-0.5 rounded px-1 font-mono text-[9px] leading-tight font-medium",
                                selected
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-background/85 text-foreground"
                              )}
                            >
                              {String(page.pageNumber)}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  ) : pagesMissingScope ? (
                    <p className="text-[11px] text-muted-foreground">
                      Re-link Canva with{" "}
                      <code className="rounded bg-muted px-1 font-mono text-[10px]">
                        bun run auth canva
                      </code>{" "}
                      to browse and preview individual pages.
                    </p>
                  ) : null}
                </div>

                <div className="grid gap-2 border-t pt-2.5">
                  <span className="text-[11px] text-muted-foreground">
                    {pdfPresetLabel(activePage)}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={onExportPdf}>
                      <FileDownIcon />
                      Export PDF (p.{String(activePage)})
                    </Button>
                    <Button variant="outline" size="sm" asChild>
                      <a href={canva.url} target="_blank" rel="noreferrer">
                        Open in Canva
                        <ExternalLinkIcon />
                      </a>
                    </Button>
                  </div>
                </div>
              </div>
            ) : editable && (d.canGenerate || d.canLinkExisting) ? (
              <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                {d.canGenerate ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      onAction("generate")
                    }}
                  >
                    <SparklesIcon />
                    {canva?.status === "error"
                      ? "Retry Canva"
                      : "Generate in Canva"}
                  </Button>
                ) : null}
                {d.canLinkExisting ? (
                  <Button variant="outline" size="sm" onClick={onLinkDesign}>
                    <Link2Icon />
                    Link existing
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Right column: 3-step operational workflow */}
          <fieldset
            disabled={pending}
            className="grid min-w-0 content-start divide-y border-t disabled:opacity-70 md:border-t-0"
          >
            <section className="grid gap-2.5 p-5">
              <Link
                to="/tasks/$id"
                params={{ id: d.designId }}
                className="group/link inline-flex w-fit items-center gap-1 text-sm font-semibold hover:underline"
              >
                1. Design
                <ArrowUpRightIcon className="size-3.5 text-muted-foreground transition-transform group-hover/link:translate-x-0.5 group-hover/link:-translate-y-0.5" />
              </Link>
              {canva?.status === "error" ? (
                <p
                  role="alert"
                  className="rounded-md border border-destructive/25 bg-destructive/10 px-2.5 py-2 text-xs text-destructive"
                >
                  {canva.message ??
                    "Canva generation failed. Check Canva before retrying."}
                </p>
              ) : null}
              {canva?.status === "running" ? (
                <p role="status" className="text-xs text-muted-foreground">
                  Creating the design in Canva…
                </p>
              ) : null}
              {canva?.status === "awaiting_manual_share" ? (
                <p className="text-xs text-muted-foreground">
                  Share the design with the team in Canva, then confirm below.
                </p>
              ) : null}
              {d.paused ? (
                <p className="text-xs text-muted-foreground">
                  Flow is currently in backlog. Start it to move into active
                  design work.
                </p>
              ) : d.designStatus === "cancelled" ? (
                <p className="text-xs text-muted-foreground">
                  Design cancelled.
                </p>
              ) : canva?.url == null &&
                canva?.status !== "running" &&
                canva?.status !== "error" &&
                !submitted ? (
                <p className="text-xs text-muted-foreground">
                  Generate a Canva draft or link an existing design to begin.
                </p>
              ) : null}
              {editable ? (
                <div className="flex flex-wrap gap-2">
                  {canva?.status === "awaiting_manual_share" ? (
                    <Button
                      size="sm"
                      onClick={() => {
                        save(() =>
                          share({
                            id: canva.id,
                            expectedStatus: "awaiting_manual_share",
                            completedMessage: "Manual step confirmed.",
                          })
                        )
                      }}
                    >
                      <CheckIcon />
                      Confirm shared
                    </Button>
                  ) : null}
                  {d.paused ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        save(() =>
                          setStatus({ id: row.flowId, status: "auto" })
                        )
                      }}
                    >
                      <PlayIcon />
                      Start certificate flow
                    </Button>
                  ) : null}
                  {!submitted &&
                  submit &&
                  canva?.status !== "awaiting_manual_share" &&
                  canva?.status !== "running" ? (
                    <Button
                      size="sm"
                      variant={canva?.url != null ? "default" : "outline"}
                      onClick={() => {
                        save(() =>
                          setStatus({ id: d.designId, status: submit })
                        )
                      }}
                    >
                      {submit === "done"
                        ? "Mark design done"
                        : "Request review"}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </section>

            <section className="grid gap-2.5 p-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">2. Approval</h3>
                <span className="text-[11px] font-medium text-muted-foreground">
                  {approvalText}
                </span>
              </div>
              {d.reviewers.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No reviewers required for this design.
                </p>
              ) : (
                <div className="grid gap-2">
                  {d.reviewers.map((r) => (
                    <div
                      key={r._id}
                      className="flex items-center justify-between gap-2 rounded-md border bg-muted/20 px-3 py-2 text-xs"
                    >
                      <span className="truncate font-medium text-foreground">
                        {r.name ?? "Reviewer"}
                      </span>
                      {r.approved ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                          <CheckIcon className="size-3.5" />
                          Approved
                        </span>
                      ) : editable && d.designStatus === "awaiting-review" ? (
                        <Button
                          size="xs"
                          onClick={() => {
                            save(() =>
                              approve({
                                taskId: d.designId,
                                reviewer: r.reviewer,
                              })
                            )
                          }}
                        >
                          Approve
                        </Button>
                      ) : (
                        <span className="text-muted-foreground">
                          {d.designStatus === "awaiting-review"
                            ? "Pending"
                            : "Needs submission"}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="grid gap-3 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link
                  to="/tasks/$id"
                  params={{ id: d.orderId }}
                  className="group/link inline-flex w-fit items-center gap-1 text-sm font-semibold hover:underline"
                >
                  3. Print order
                  <ArrowUpRightIcon className="size-3.5 text-muted-foreground transition-transform group-hover/link:translate-x-0.5 group-hover/link:-translate-y-0.5" />
                </Link>
                {d.batch ? (
                  <Link
                    to="/tasks/$id"
                    params={{ id: d.batch.id }}
                    className="text-xs text-primary hover:underline"
                  >
                    {d.batch.name} ↗
                  </Link>
                ) : null}
              </div>

              {d.orderStatus === "done" ? (
                <div className="grid gap-1 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3 text-xs break-words">
                  <strong className="flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-300">
                    <PackageCheckIcon className="size-4" />
                    Ordered{d.purchase ? ` · ${d.purchase.supplier}` : ""}
                  </strong>
                  {d.purchase?.reference != null ? (
                    <span>Reference {d.purchase.reference}</span>
                  ) : null}
                  {d.purchase ? (
                    <span className="text-muted-foreground">
                      {formatDateTime(d.purchase.recorded.at)}
                    </span>
                  ) : null}
                  {companions.length ? (
                    <p className="mt-1 text-muted-foreground">
                      Ordered with {companions.join(", ")}
                    </p>
                  ) : null}
                </div>
              ) : d.orderStatus === "cancelled" ? (
                <p className="text-xs text-muted-foreground">Order cancelled</p>
              ) : (
                <>
                  {editable ? (
                    <div className="grid gap-1.5">
                      <div className="flex items-center justify-between">
                        <label
                          htmlFor="cert-order-due"
                          className="text-xs text-muted-foreground"
                        >
                          Order by
                        </label>
                        {!dateDirty && d.dueDate !== null ? (
                          <button
                            type="button"
                            className="text-[11px] text-muted-foreground hover:text-foreground hover:underline"
                            onClick={() => {
                              save(async () => {
                                await setDueDate({
                                  id: d.orderId,
                                  dueDate: null,
                                })
                                setDraftDate(undefined)
                              })
                            }}
                          >
                            Clear
                          </button>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-2">
                        <Input
                          id="cert-order-due"
                          type="date"
                          autoFocus={focusDate}
                          value={due}
                          onChange={(event) => {
                            setDraftDate(event.target.value)
                          }}
                          className="h-8 flex-1 text-xs text-foreground"
                        />
                        {dateDirty ? (
                          <Button
                            size="sm"
                            onClick={() => {
                              save(async () => {
                                await setDueDate({
                                  id: d.orderId,
                                  dueDate: due || null,
                                })
                                setDraftDate(undefined)
                              })
                            }}
                          >
                            Save
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {d.dueDate !== null
                        ? `Order by ${formatDate(d.dueDate)}`
                        : "No deadline set"}
                    </p>
                  )}

                  {d.otherProject ? (
                    <p className="text-xs text-muted-foreground">
                      This order is planned in another project.
                    </p>
                  ) : !d.canOrder ? (
                    <p className="text-xs text-muted-foreground">
                      Finish design and approval before recording a purchase.
                    </p>
                  ) : null}

                  {editable && (d.canPlan || d.canOrder) ? (
                    <div className="flex flex-wrap gap-2 pt-0.5">
                      {d.canOrder ? (
                        <Button
                          size="sm"
                          onClick={() => {
                            onAction("order")
                          }}
                        >
                          <PackageCheckIcon />
                          Record order
                        </Button>
                      ) : null}
                      {d.canPlan ? (
                        <Button
                          variant="outline"
                          size="sm"
                          title="Create a project task to track this print batch"
                          onClick={() => {
                            onAction("plan")
                          }}
                        >
                          <LayersIcon />
                          Plan batch
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </>
              )}
            </section>
          </fieldset>
        </div>

        {error !== null ? (
          <p
            role="alert"
            className="border-t px-5 py-3 text-xs text-destructive"
          >
            {error}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
