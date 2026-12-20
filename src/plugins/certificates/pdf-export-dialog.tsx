import { useAction, useMutation } from "convex/react"
import {
  AlertCircleIcon,
  ArrowRightIcon,
  CheckCircle2Icon,
  DownloadIcon,
  ExternalLinkIcon,
} from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Item, ItemActions, ItemContent, ItemMedia } from "@/components/ui/item"
import { ResponsiveModal } from "@/components/ui/responsive-modal"
import { Spinner } from "@/components/ui/spinner"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { unknownErrorMessage } from "@/convex/integrations/errorPayload"
import type { ProjectPageData } from "@/features/shared/page-data"
import { target, type CompleteRow } from "./board"
import { PageStepper } from "./page-stepper"
import { CertificatePreviewFrame } from "./preview-frame"

type ExportState =
  | { kind: "idle" }
  | { kind: "exporting" }
  | { kind: "ready"; urls: string[]; filename: string; pageNumber: number }
  | { kind: "error"; message: string; missingScope: boolean }

async function triggerBrowserDownload(url: string, filename: string) {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Download failed (HTTP ${String(response.status)}).`)
  }
  const blob = await response.blob()
  const objectUrl = URL.createObjectURL(blob)
  try {
    const anchor = document.createElement("a")
    anchor.href = objectUrl
    anchor.download = filename
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
  } finally {
    window.setTimeout(() => {
      URL.revokeObjectURL(objectUrl)
    }, 5_000)
  }
}

function ExportRow({
  row,
  projectId,
  pageNumber,
  state,
  onPageChange,
  onExport,
}: {
  row: CompleteRow
  projectId: Id<"projects">
  pageNumber: number
  state: ExportState
  onPageChange: (page: number) => void
  onExport: () => void
}) {
  const getPages = useAction(api.plugins.canva.exports.getDesignPages)
  const setPdfPage = useMutation(api.plugins.certificates.mutations.setPdfPage)
  const canva = row.details.canva
  const canvaId = canva?.id
  const canvaUrl = canva?.url ?? null
  const [pages, setPages] = useState<
    { pageNumber: number; thumbnailUrl: string | null }[] | null
  >(null)
  const [savingPage, setSavingPage] = useState(false)
  const pageCount = pages !== null && pages.length > 0 ? pages.length : null
  const activeThumb =
    pages?.find((p) => p.pageNumber === pageNumber)?.thumbnailUrl ?? null

  useEffect(() => {
    if (canvaId === undefined || canvaUrl === null) return
    let active = true
    void getPages({ id: canvaId })
      .then((res) => {
        if (active && res.success) {
          setPages(res.pages)
        }
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [canvaId, canvaUrl, getPages])

  function commitPage(next: number) {
    onPageChange(next)
    if (row.details.canEdit && next !== row.details.pdfPage) {
      setSavingPage(true)
      void setPdfPage({
        projectId,
        item: target(row),
        pageNumber: next,
      })
        .catch(() => undefined)
        .finally(() => {
          setSavingPage(false)
        })
    }
  }

  return (
    <li className="grid gap-2.5">
      <Item size="sm" className="rounded-none">
        <ItemMedia>
          <CertificatePreviewFrame
            name={row.name}
            details={row.details}
            pageNumber={pageNumber}
            overrideThumbnailUrl={activeThumb}
            compact
          />
        </ItemMedia>
        <ItemContent className="min-w-36 gap-0.5">
          <span className="truncate text-sm font-medium">{row.name}</span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {pageCount !== null
              ? `Page ${String(pageNumber)} of ${String(pageCount)}`
              : `Page ${String(pageNumber)}`}
            {savingPage ? " · Saving…" : ""}
          </span>
        </ItemContent>
        <ItemActions className="flex-wrap">
          <PageStepper
            value={pageNumber}
            max={pageCount}
            disabled={state.kind === "exporting"}
            ariaLabel={`Page for ${row.name}`}
            onCommit={commitPage}
          />
          {canva?.url != null ? (
            <Button variant="ghost" size="sm" asChild>
              <a href={canva.url} target="_blank" rel="noreferrer">
                Canva
                <ExternalLinkIcon />
              </a>
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant={state.kind === "ready" ? "outline" : "default"}
            disabled={canva?.url == null || state.kind === "exporting"}
            onClick={onExport}
          >
            {state.kind === "exporting" ? (
              <>
                <Spinner />
                Exporting…
              </>
            ) : state.kind === "ready" ? (
              <>
                <CheckCircle2Icon />
                Download again
              </>
            ) : (
              <>
                <DownloadIcon />
                PDF
              </>
            )}
          </Button>
        </ItemActions>
      </Item>
      {state.kind === "error" ? (
        <div className="px-3 pb-3">
          <Alert variant="destructive">
            <AlertCircleIcon />
            <AlertDescription className="wrap-anywhere">
              {state.message}
            </AlertDescription>
          </Alert>
        </div>
      ) : null}
      {state.kind === "ready" && state.urls.length > 0 ? (
        <div className="px-3 pb-3">
          <Alert>
            <CheckCircle2Icon />
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Page {String(state.pageNumber)} exported as {state.filename}
              </span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  const fileUrl = state.urls[0]
                  if (fileUrl === undefined) return
                  void triggerBrowserDownload(fileUrl, state.filename).catch(
                    (caught: unknown) => {
                      toast.error(unknownErrorMessage(caught))
                    }
                  )
                }}
              >
                <DownloadIcon />
                Download
              </Button>
            </AlertDescription>
          </Alert>
        </div>
      ) : null}
    </li>
  )
}

export function PdfExportDialog({
  rows,
  project,
  close,
  onProceedToOrder,
}: {
  rows: CompleteRow[]
  project: ProjectPageData
  close: () => void
  onProceedToOrder?: () => void
}) {
  const exportPdf = useAction(api.plugins.canva.exports.exportPdf)
  const [pages, setPages] = useState<Record<string, number>>(() =>
    Object.fromEntries(rows.map((row) => [row.flowId, row.details.pdfPage]))
  )
  const [states, setStates] = useState<Record<string, ExportState>>({})
  const [batchRunning, setBatchRunning] = useState(false)

  const canOrderAll =
    project.canUpdate && rows.every((row) => row.details.canOrder)

  async function runExport(row: CompleteRow) {
    const canva = row.details.canva
    if (canva?.url == null) return
    const pageNumber = pages[row.flowId] ?? row.details.pdfPage
    setStates((prev) => ({
      ...prev,
      [row.flowId]: { kind: "exporting" },
    }))
    try {
      const result = await exportPdf({
        id: canva.id,
        pageNumber,
        quality: "pro",
      })
      if (!result.success) {
        setStates((prev) => ({
          ...prev,
          [row.flowId]: {
            kind: "error",
            message: result.message,
            missingScope: result.missingScope,
          },
        }))
        return
      }
      setStates((prev) => ({
        ...prev,
        [row.flowId]: {
          kind: "ready",
          urls: result.urls,
          filename: result.filename,
          pageNumber,
        },
      }))
      const fileUrl = result.urls[0]
      if (fileUrl !== undefined) {
        await triggerBrowserDownload(fileUrl, result.filename).catch(
          (caught: unknown) => {
            toast.error(unknownErrorMessage(caught))
          }
        )
      }
    } catch (caught) {
      setStates((prev) => ({
        ...prev,
        [row.flowId]: {
          kind: "error",
          message: unknownErrorMessage(caught, { includeConvexError: true }),
          missingScope: false,
        },
      }))
    }
  }

  async function exportAll() {
    setBatchRunning(true)
    try {
      for (const row of rows) {
        if (row.details.canva?.url == null) continue
        await runExport(row)
      }
      toast.success("PDF export batch finished")
    } finally {
      setBatchRunning(false)
    }
  }

  const readyCount = rows.filter(
    (row) => states[row.flowId]?.kind === "ready"
  ).length

  return (
    <ResponsiveModal.Root
      open
      onOpenChange={(open) => {
        if (!open && !batchRunning) close()
      }}
    >
      <ResponsiveModal.Content
        desktopClassName="sm:max-w-2xl"
        showCloseButton={!batchRunning}
      >
        <ResponsiveModal.Header>
          <ResponsiveModal.Title>
            Export certificate PDF{rows.length === 1 ? "" : "s"}
          </ResponsiveModal.Title>
          <ResponsiveModal.Description>
            Choose the page to export for each certificate (defaults to page 1
            and saves your choice).
          </ResponsiveModal.Description>
        </ResponsiveModal.Header>

        <ResponsiveModal.Body className="grid content-start gap-4">
          <ul className="divide-y overflow-hidden rounded-lg border">
            {rows.map((row) => (
              <ExportRow
                key={row.flowId}
                row={row}
                projectId={project._id}
                pageNumber={pages[row.flowId] ?? row.details.pdfPage}
                state={states[row.flowId] ?? { kind: "idle" }}
                onPageChange={(next) => {
                  setPages((prev) => ({ ...prev, [row.flowId]: next }))
                }}
                onExport={() => {
                  void runExport(row)
                }}
              />
            ))}
          </ul>
        </ResponsiveModal.Body>

        <ResponsiveModal.Footer className="flex flex-wrap items-center justify-between gap-2 sm:justify-between">
          <span className="text-xs text-muted-foreground tabular-nums">
            {readyCount > 0
              ? `${String(readyCount)} of ${String(rows.length)} exported`
              : `${String(rows.length)} certificate${rows.length === 1 ? "" : "s"}`}
          </span>
          <div className="flex flex-wrap justify-end gap-2">
            <ResponsiveModal.Close asChild>
              <Button type="button" variant="outline" disabled={batchRunning}>
                Close
              </Button>
            </ResponsiveModal.Close>
            {rows.length > 1 ? (
              <Button
                type="button"
                variant={canOrderAll && readyCount > 0 ? "outline" : "default"}
                disabled={batchRunning}
                onClick={() => {
                  void exportAll()
                }}
              >
                {batchRunning ? (
                  <>
                    <Spinner />
                    Exporting…
                  </>
                ) : (
                  <>
                    <DownloadIcon />
                    Export all PDFs
                  </>
                )}
              </Button>
            ) : null}
            {canOrderAll && onProceedToOrder ? (
              <Button
                type="button"
                variant={readyCount > 0 ? "default" : "secondary"}
                disabled={batchRunning}
                onClick={onProceedToOrder}
              >
                Record order
                <ArrowRightIcon />
              </Button>
            ) : null}
          </div>
        </ResponsiveModal.Footer>
      </ResponsiveModal.Content>
    </ResponsiveModal.Root>
  )
}
