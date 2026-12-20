import { useAction, useMutation } from "convex/react"
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  DownloadIcon,
  ExternalLinkIcon,
  FileDownIcon,
  MinusIcon,
  PlusIcon,
  PrinterIcon,
} from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { unknownErrorMessage } from "@/convex/integrations/errorPayload"
import type { ProjectPageData } from "@/features/shared/page-data"
import { PDF_PRINT_PRESET, target, type CompleteRow } from "./board"
import { CertificatePreviewFrame } from "./preview-frame"

type ExportState =
  | { kind: "idle" }
  | { kind: "exporting" }
  | { kind: "ready"; urls: string[]; filename: string; pageNumber: number }
  | { kind: "error"; message: string; missingScope: boolean }

function triggerBrowserDownload(url: string, filename: string) {
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = filename
  anchor.target = "_blank"
  anchor.rel = "noreferrer"
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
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
    const clamped = Math.max(
      1,
      Math.min(pageCount ?? 200, Math.round(next) || 1)
    )
    onPageChange(clamped)
    if (row.details.canEdit && clamped !== row.details.pdfPage) {
      setSavingPage(true)
      void setPdfPage({
        projectId,
        item: target(row),
        pageNumber: clamped,
      })
        .catch(() => undefined)
        .finally(() => {
          setSavingPage(false)
        })
    }
  }

  return (
    <li className="grid gap-2.5 p-3">
      <div className="flex flex-wrap items-center gap-3">
        <CertificatePreviewFrame
          name={row.name}
          details={row.details}
          pageNumber={pageNumber}
          overrideThumbnailUrl={activeThumb}
          compact
        />
        <div className="grid min-w-36 flex-1 gap-0.5">
          <span className="truncate text-sm font-medium">{row.name}</span>
          <span className="text-xs text-muted-foreground">
            {pageCount !== null
              ? `Page ${String(pageNumber)} of ${String(pageCount)}`
              : `Page ${String(pageNumber)}`}
            {savingPage ? " · Saving…" : ""}
          </span>
        </div>
        <div
          className="flex items-center gap-1"
          aria-label={`Page for ${row.name}`}
        >
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="Previous page"
            disabled={pageNumber <= 1 || state.kind === "exporting"}
            onClick={() => {
              commitPage(pageNumber - 1)
            }}
          >
            <MinusIcon />
          </Button>
          <Input
            type="number"
            min={1}
            max={pageCount ?? 200}
            value={pageNumber}
            disabled={state.kind === "exporting"}
            aria-label={`Page number for ${row.name}`}
            className="h-7 w-14 text-center text-xs tabular-nums"
            onChange={(event) => {
              const parsed = Number.parseInt(event.target.value, 10)
              if (Number.isFinite(parsed) && parsed >= 1) {
                onPageChange(Math.min(pageCount ?? 200, parsed))
              }
            }}
            onBlur={() => {
              commitPage(pageNumber)
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="Next page"
            disabled={
              (pageCount !== null && pageNumber >= pageCount) ||
              state.kind === "exporting"
            }
            onClick={() => {
              commitPage(pageNumber + 1)
            }}
          >
            <PlusIcon />
          </Button>
        </div>
        <div className="flex items-center gap-1.5">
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
                <Spinner className="size-3.5" />
                Exporting…
              </>
            ) : state.kind === "ready" ? (
              <>
                <CheckCircle2Icon className="text-emerald-600 dark:text-emerald-400" />
                Download again
              </>
            ) : (
              <>
                <DownloadIcon />
                PDF
              </>
            )}
          </Button>
        </div>
      </div>
      {state.kind === "error" ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-destructive/25 bg-destructive/10 px-2.5 py-2 text-xs text-destructive"
        >
          <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" />
          <span className="wrap-anywhere">{state.message}</span>
        </div>
      ) : null}
      {state.kind === "ready" && state.urls.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/20 bg-emerald-500/5 px-2.5 py-1.5 text-xs">
          <span className="text-emerald-700 dark:text-emerald-300">
            Page {String(state.pageNumber)} exported as {state.filename}
          </span>
          <a
            href={state.urls[0]}
            download={state.filename}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-primary hover:underline"
          >
            Open file ↗
          </a>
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
      if (result.urls[0]) {
        triggerBrowserDownload(result.urls[0], result.filename)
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
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !batchRunning) close()
      }}
    >
      <DialogContent
        className="max-h-[90dvh] gap-0 overflow-y-auto p-0 sm:max-w-2xl"
        showCloseButton={!batchRunning}
      >
        <DialogHeader className="gap-1 border-b px-5 py-4 pr-12">
          <DialogTitle className="flex items-center gap-2 text-base">
            <FileDownIcon className="size-4 text-primary" />
            Export certificate PDF{rows.length === 1 ? "" : "s"}
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Choose the page to export for each certificate (defaults to page 1
            and saves your choice).
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 p-5">
          <div className="grid gap-2 rounded-lg border border-amber-500/25 bg-amber-500/5 p-3 text-xs">
            <div className="flex flex-wrap items-center gap-1.5 font-medium text-amber-800 dark:text-amber-300">
              <PrinterIcon className="size-3.5 shrink-0" />
              <span>Target print preset:</span>
              <span className="rounded bg-background/80 px-1.5 py-0.5 font-mono text-[11px] ring-1 ring-amber-500/25">
                {PDF_PRINT_PRESET.format}
              </span>
              <span className="rounded bg-background/80 px-1.5 py-0.5 font-mono text-[11px] ring-1 ring-amber-500/25">
                {PDF_PRINT_PRESET.colorSpace}
              </span>
              <span className="rounded bg-background/80 px-1.5 py-0.5 font-mono text-[11px] ring-1 ring-amber-500/25">
                {PDF_PRINT_PRESET.marks}
              </span>
            </div>
            <p className="text-muted-foreground">
              Direct downloads use Canva&apos;s Connect API (high-quality PDF,
              selected page only). Canva&apos;s public API does not expose{" "}
              <strong className="font-medium text-foreground">CMYK</strong>,{" "}
              <strong className="font-medium text-foreground">
                crop marks
              </strong>
              , or{" "}
              <strong className="font-medium text-foreground">bleed</strong>{" "}
              flags — for press-ready files with those settings, open the design
              in Canva and choose Share → Download → PDF Print.
            </p>
          </div>

          <ul className="max-h-80 divide-y overflow-y-auto rounded-lg border">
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
        </div>

        <DialogFooter className="flex-wrap gap-2 border-t bg-muted/20 px-5 py-3 sm:justify-between">
          <div className="text-xs text-muted-foreground">
            {readyCount > 0
              ? `${String(readyCount)} of ${String(rows.length)} exported`
              : `${String(rows.length)} certificate${rows.length === 1 ? "" : "s"}`}
          </div>
          <div className="flex flex-wrap gap-2">
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={batchRunning}>
                Close
              </Button>
            </DialogClose>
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
                    <Spinner className="size-3.5" />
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
                Record order →
              </Button>
            ) : null}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
