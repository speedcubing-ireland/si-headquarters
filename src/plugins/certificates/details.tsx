import { Link } from "@tanstack/react-router"
import { useAction, useMutation } from "convex/react"
import {
  AlertCircleIcon,
  ArrowUpRightIcon,
  CalendarIcon,
  CheckIcon,
  ExternalLinkIcon,
  FileDownIcon,
  LayersIcon,
  Link2Icon,
  PackageCheckIcon,
  PlayIcon,
  SparklesIcon,
} from "lucide-react"
import { useEffect, useState } from "react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item"
import { ResponsiveModal } from "@/components/ui/responsive-modal"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { unknownErrorMessage } from "@/convex/integrations/errorPayload"
import { formatDate, formatDateTime } from "@/lib/format/dates"
import {
  approvalLabel,
  orderLabel,
  statusSummary,
  target,
  type BatchAction,
  type CompleteRow,
} from "./board"
import { CertificatePreviewFrame } from "./preview-frame"

interface DesignPage {
  id: string | null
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
  const [designPages, setDesignPages] = useState<{
    designId: string
    pages: DesignPage[]
  }>()
  const [pageDraft, setPageDraft] = useState<{
    savedPage: number
    designId: string | null | undefined
    value: string
  }>()
  const [pageSaving, setPageSaving] = useState(false)
  const [pageError, setPageError] = useState<string | null>(null)
  const due = draftDate ?? d.dueDate ?? ""
  const dateDirty = due !== (d.dueDate ?? "")
  const canva = d.canva
  const canvaId = canva?.id
  const designId = canva?.designId
  const pages =
    designPages && designPages.designId === designId ? designPages.pages : []
  const pageValue =
    pageDraft &&
    pageDraft.designId === designId &&
    pageDraft.savedPage === d.pdfPage
      ? pageDraft.value
      : String(d.pdfPage)
  const selectedPage = Number(pageValue)
  const selectedPageId =
    pages.find((page) => page.pageNumber === selectedPage)?.id ?? null
  const pageChanged =
    d.pdfPageId !== null &&
    pages.length > 0 &&
    selectedPage === d.pdfPage &&
    selectedPageId !== d.pdfPageId
  const pageDirty = selectedPage !== d.pdfPage || pageChanged
  const pageValid =
    Number.isInteger(selectedPage) &&
    selectedPage >= 1 &&
    selectedPage <= 200 &&
    (pages.length === 0 ||
      pages.some((page) => page.pageNumber === selectedPage))
  const previewPage = pageValid && pages.length > 0 ? selectedPage : d.pdfPage
  const previewThumbnail =
    pages.find((page) => page.pageNumber === previewPage)?.thumbnailUrl ?? null
  const previewLoading =
    editable && designId != null && designPages?.designId !== designId

  useEffect(() => {
    if (!editable || canvaId === undefined || designId == null) return
    let active = true
    void getPages({ id: canvaId })
      .then((result) => {
        if (active)
          setDesignPages({
            designId,
            pages: result.success ? result.pages : [],
          })
      })
      .catch(() => {
        if (active) setDesignPages({ designId, pages: [] })
      })
    return () => {
      active = false
    }
  }, [canvaId, designId, editable, getPages])

  function changePdfPage(value: string) {
    setPageError(null)
    setPageDraft({ savedPage: d.pdfPage, designId, value })
  }

  async function savePdfPage() {
    if (!editable || !pageValid || !pageDirty || pageSaving) return
    setPageSaving(true)
    setPageError(null)
    try {
      await setPdfPage({
        projectId,
        item: target(row),
        pageNumber: selectedPage,
        pageId: selectedPageId ?? undefined,
      })
    } catch (caught) {
      setPageError(unknownErrorMessage(caught, { includeConvexError: true }))
    } finally {
      setPageSaving(false)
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
    <ResponsiveModal.Root
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <ResponsiveModal.Content desktopClassName="sm:max-w-3xl">
        <ResponsiveModal.Header className="gap-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <ResponsiveModal.Title className="leading-tight wrap-anywhere">
              {row.name}
            </ResponsiveModal.Title>
            <Badge variant="outline">{statusSummary(d).label}</Badge>
          </div>
          <ResponsiveModal.Description className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <span className="inline-flex items-center gap-1 tabular-nums">
              <CalendarIcon className="size-3" />
              {row.start !== null ? formatDate(row.start) : "Date TBC"}
            </span>
            <span aria-hidden className="text-muted-foreground/40">
              ·
            </span>
            <Link
              className="inline-flex items-center gap-0.5 text-muted-foreground no-underline transition-colors hover:text-foreground hover:underline"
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
              className="inline-flex items-center gap-0.5 text-muted-foreground no-underline transition-colors hover:text-foreground hover:underline"
              to="/tasks/$id"
              params={{ id: row.flowId }}
            >
              Certificate flow
              <ArrowUpRightIcon className="size-3 opacity-70" />
            </Link>
          </ResponsiveModal.Description>
        </ResponsiveModal.Header>

        <ResponsiveModal.Body className="p-0">
          <div className="grid md:grid-cols-[1.08fr_1fr] md:divide-x">
            {/* Left column: Visual preview & artwork actions */}
            <div className="flex flex-col gap-4 p-4 sm:p-5">
              <CertificatePreviewFrame
                name={row.name}
                details={d}
                pageNumber={previewPage}
                overrideThumbnailUrl={previewThumbnail}
                loading={previewLoading}
              />

              {canva?.url != null ? (
                <div className="grid gap-3">
                  {editable ? (
                    <Field>
                      <FieldLabel htmlFor="certificate-pdf-page">
                        PDF page
                      </FieldLabel>
                      <div className="flex items-center gap-2">
                        {pages.length > 0 ? (
                          <NativeSelect
                            id="certificate-pdf-page"
                            value={pageValue}
                            disabled={pageSaving}
                            onChange={(event) => {
                              changePdfPage(event.target.value)
                            }}
                          >
                            {!pageValid ? (
                              <NativeSelectOption value={pageValue} disabled>
                                Page {pageValue} (unavailable)
                              </NativeSelectOption>
                            ) : null}
                            {pages.map(({ pageNumber }) => (
                              <NativeSelectOption
                                key={pageNumber}
                                value={pageNumber}
                              >
                                Page {pageNumber}
                              </NativeSelectOption>
                            ))}
                          </NativeSelect>
                        ) : (
                          <Input
                            id="certificate-pdf-page"
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={200}
                            value={pageValue}
                            disabled={pageSaving}
                            onChange={(event) => {
                              changePdfPage(event.target.value)
                            }}
                            className="w-24"
                          />
                        )}
                        {pageDirty ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={!pageValid || pageSaving}
                            onClick={() => {
                              void savePdfPage()
                            }}
                          >
                            {pageSaving ? "Saving…" : "Save page"}
                          </Button>
                        ) : null}
                      </div>
                      {!pageValid ? (
                        <FieldError>
                          Choose a page available in this design.
                        </FieldError>
                      ) : pageChanged ? (
                        <FieldError>
                          This page changed in Canva. Review the preview before
                          saving.
                        </FieldError>
                      ) : null}
                      {pageError !== null ? (
                        <FieldError>{pageError}</FieldError>
                      ) : null}
                    </Field>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      PDF page {d.pdfPage}
                    </p>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {editable ? (
                      <Button
                        size="sm"
                        disabled={pageDirty || pageSaving || !pageValid}
                        onClick={onExportPdf}
                      >
                        <FileDownIcon />
                        Download PDF
                      </Button>
                    ) : null}
                    <Button variant="outline" size="sm" asChild>
                      <a href={canva.url} target="_blank" rel="noreferrer">
                        Open in Canva
                        <ExternalLinkIcon />
                      </a>
                    </Button>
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
              <section className="grid gap-2.5 p-4 sm:p-5">
                <Link
                  to="/tasks/$id"
                  params={{ id: d.designId }}
                  className="group/link inline-flex w-fit items-center gap-1 text-sm font-semibold hover:underline"
                >
                  1. Design
                  <ArrowUpRightIcon className="size-3.5 text-muted-foreground transition-transform group-hover/link:translate-x-0.5 group-hover/link:-translate-y-0.5" />
                </Link>
                {canva?.status === "error" ? (
                  <Alert variant="destructive">
                    <AlertCircleIcon />
                    <AlertDescription>
                      {canva.message ??
                        "Canva generation failed. Check Canva before retrying."}
                    </AlertDescription>
                  </Alert>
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

              <section className="grid gap-2.5 p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">2. Approval</h3>
                  <Badge variant="outline">{approvalText}</Badge>
                </div>
                {d.reviewers.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No reviewers required for this design.
                  </p>
                ) : (
                  <ItemGroup className="gap-2">
                    {d.reviewers.map((r) => (
                      <Item key={r._id} variant="muted" size="xs">
                        <ItemContent>
                          <ItemTitle className="text-xs">
                            {r.name ?? "Reviewer"}
                          </ItemTitle>
                        </ItemContent>
                        <ItemActions>
                          {r.approved ? (
                            <Badge variant="outline">
                              <CheckIcon />
                              Approved
                            </Badge>
                          ) : editable &&
                            d.designStatus === "awaiting-review" ? (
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
                            <span className="text-xs text-muted-foreground">
                              {d.designStatus === "awaiting-review"
                                ? "Pending"
                                : "Needs submission"}
                            </span>
                          )}
                        </ItemActions>
                      </Item>
                    ))}
                  </ItemGroup>
                )}
              </section>

              <section className="grid gap-3 p-4 sm:p-5">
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
                    <Button variant="ghost" size="xs" asChild>
                      <Link
                        to="/projects/$id"
                        params={{ id: projectId }}
                        search={{ workbenchTask: d.batch.id }}
                        onClick={close}
                      >
                        Open print batch
                        <ArrowUpRightIcon />
                      </Link>
                    </Button>
                  ) : null}
                </div>

                {d.orderRecorded ? (
                  <Alert>
                    <PackageCheckIcon />
                    <AlertTitle>
                      {orderLabel(d)}
                      {d.purchase ? ` · ${d.purchase.supplier}` : ""}
                    </AlertTitle>
                    {d.purchase || companions.length > 0 ? (
                      <AlertDescription className="grid gap-0.5 text-xs">
                        {d.purchase?.reference != null ? (
                          <span>Reference {d.purchase.reference}</span>
                        ) : null}
                        {d.purchase ? (
                          <span>{formatDateTime(d.purchase.recorded.at)}</span>
                        ) : null}
                        {companions.length ? (
                          <span>Ordered with {companions.join(", ")}</span>
                        ) : null}
                      </AlertDescription>
                    ) : null}
                  </Alert>
                ) : d.orderStatus === "done" ? (
                  <Alert>
                    <AlertCircleIcon />
                    <AlertDescription>{orderLabel(d)}</AlertDescription>
                  </Alert>
                ) : d.orderStatus === "cancelled" ? (
                  <p className="text-xs text-muted-foreground">
                    Order cancelled
                  </p>
                ) : (
                  <>
                    {editable ? (
                      <Field>
                        <div className="flex items-center justify-between gap-2">
                          <FieldLabel
                            htmlFor="cert-order-due"
                            className="text-xs text-muted-foreground"
                          >
                            Order by
                          </FieldLabel>
                          {!dateDirty && d.dueDate !== null ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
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
                            </Button>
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
                            className="h-8 flex-1 text-xs"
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
                      </Field>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        {d.dueDate !== null
                          ? `Order by ${formatDate(d.dueDate)}`
                          : "No deadline set"}
                      </p>
                    )}

                    {d.previousPurchase != null ? (
                      <p className="text-sm text-muted-foreground">
                        Previous order: {d.previousPurchase.supplier}
                        {d.previousPurchase.reference !== null
                          ? ` · ${d.previousPurchase.reference}`
                          : ""}
                        {" · "}
                        {formatDateTime(d.previousPurchase.recorded.at)}
                      </p>
                    ) : null}

                    {d.otherProject ? (
                      <p className="text-xs text-muted-foreground">
                        This order is planned in another project.
                      </p>
                    ) : !d.canOrder ? (
                      <p className="text-xs text-muted-foreground">
                        Finish design and approval before recording a purchase.
                      </p>
                    ) : null}

                    {editable && !d.batch && (d.canPlan || d.canOrder) ? (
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
                            onClick={() => {
                              onAction("plan")
                            }}
                          >
                            <LayersIcon />
                            Create print batch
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
            <div className="border-t p-4">
              <Alert variant="destructive">
                <AlertCircleIcon />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            </div>
          ) : null}
        </ResponsiveModal.Body>
      </ResponsiveModal.Content>
    </ResponsiveModal.Root>
  )
}
