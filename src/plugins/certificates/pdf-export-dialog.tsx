import { useAction } from "convex/react"
import { AlertCircleIcon, DownloadIcon } from "lucide-react"
import { useState } from "react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@/components/ui/item"
import { ResponsiveModal } from "@/components/ui/responsive-modal"
import { Spinner } from "@/components/ui/spinner"
import { api } from "@/convex/_generated/api"
import { unknownErrorMessage } from "@/convex/integrations/errorPayload"
import type { ProjectPageData } from "@/features/shared/page-data"
import type { CompleteRow } from "./board"

type ExportState =
  | { kind: "preparing" }
  | { kind: "error"; message: string; reviewPage: boolean }
  | {
      kind: "prepared"
      url: string
      filename: string
      downloading?: boolean
      requested?: boolean
      error?: string
    }

export function PdfExportDialog({
  rows,
  project,
  close,
  onEditPage,
}: {
  rows: CompleteRow[]
  project: ProjectPageData
  close: () => void
  onEditPage?: (row: CompleteRow) => void
}) {
  const exportPdf = useAction(api.plugins.canva.exports.exportPdf)
  const [states, setStates] = useState<Partial<Record<string, ExportState>>>({})
  const [batchRunning, setBatchRunning] = useState(false)
  const busy =
    batchRunning ||
    rows.some(({ flowId }) => {
      const state = states[flowId]
      return (
        state?.kind === "preparing" ||
        (state?.kind === "prepared" && state.downloading === true)
      )
    })

  function update(row: CompleteRow, state: ExportState) {
    setStates((previous) => ({ ...previous, [row.flowId]: state }))
  }

  async function prepare(row: CompleteRow) {
    const { pdfPage, pdfPageId, canva } = row.details
    if (canva?.designId == null) return
    update(row, { kind: "preparing" })
    try {
      const result = await exportPdf({
        projectId: project._id,
        flowId: row.flowId,
        expectedDesignId: canva.designId,
        expectedPageNumber: pdfPage,
        expectedPageId: pdfPageId ?? undefined,
      })
      update(
        row,
        result.success
          ? { kind: "prepared", url: result.url, filename: result.filename }
          : {
              kind: "error",
              message: result.message,
              reviewPage: result.reviewPage,
            }
      )
    } catch (caught) {
      update(row, {
        kind: "error",
        message: unknownErrorMessage(caught, { includeConvexError: true }),
        reviewPage: false,
      })
    }
  }

  async function download(
    row: CompleteRow,
    state: Extract<ExportState, { kind: "prepared" }>
  ) {
    update(row, { ...state, downloading: true, error: undefined })
    try {
      const response = await fetch(state.url)
      if ([401, 403, 404, 410].includes(response.status)) {
        update(row, {
          kind: "error",
          message:
            "This Canva download is no longer available. Prepare it again.",
          reviewPage: false,
        })
        return
      }
      if (!response.ok) throw new Error("Couldn’t download the prepared PDF.")
      const objectUrl = URL.createObjectURL(await response.blob())
      const link = document.createElement("a")
      try {
        link.href = objectUrl
        link.download = state.filename
        document.body.append(link)
        link.click()
      } finally {
        link.remove()
        window.setTimeout(() => {
          URL.revokeObjectURL(objectUrl)
        }, 5_000)
      }
      update(row, { ...state, requested: true, error: undefined })
    } catch (caught) {
      update(row, { ...state, error: unknownErrorMessage(caught) })
    }
  }

  const remaining = rows.filter((row) => {
    const state = states[row.flowId]
    return (
      row.details.canva?.designId != null &&
      (state === undefined || (state.kind === "error" && !state.reviewPage))
    )
  })
  const prepared = rows.filter((row) => states[row.flowId]?.kind === "prepared")
  const failed = rows.filter((row) => {
    const state = states[row.flowId]
    return (
      state?.kind === "error" ||
      (state?.kind === "prepared" && state.error != null)
    )
  })

  async function prepareRemaining() {
    setBatchRunning(true)
    try {
      for (const row of remaining) await prepare(row)
    } finally {
      setBatchRunning(false)
    }
  }

  return (
    <ResponsiveModal.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) close()
      }}
    >
      <ResponsiveModal.Content
        desktopClassName="sm:max-w-xl"
        showCloseButton={!busy}
      >
        <ResponsiveModal.Header>
          <ResponsiveModal.Title>
            Download certificate PDF{rows.length === 1 ? "" : "s"}
          </ResponsiveModal.Title>
          <ResponsiveModal.Description>
            PDFs use the page saved in each certificate’s details.
          </ResponsiveModal.Description>
        </ResponsiveModal.Header>

        <ResponsiveModal.Body>
          <ul className="divide-y">
            {rows.map((row) => {
              const state = states[row.flowId]
              const preparing = state?.kind === "preparing"
              const file = state?.kind === "prepared" ? state : null
              const downloading = file?.downloading === true
              const downloadRequested = file?.requested === true
              const error =
                state?.kind === "error" ? state.message : file?.error
              const reviewPage = state?.kind === "error" && state.reviewPage
              let actionLabel = "Prepare PDF"
              if (preparing) actionLabel = "Preparing…"
              else if (downloading) actionLabel = "Starting download…"
              else if (file?.error != null) actionLabel = "Retry download"
              else if (downloadRequested) actionLabel = "Download again"
              else if (file) actionLabel = "Download PDF"
              else if (state?.kind === "error")
                actionLabel = "Retry preparation"
              return (
                <li key={row.flowId}>
                  <Item size="sm">
                    <ItemContent>
                      <ItemTitle>{row.name}</ItemTitle>
                      <ItemDescription>
                        Page {row.details.pdfPage}
                        {downloadRequested
                          ? " · Download requested"
                          : file
                            ? " · Ready to download"
                            : ""}
                      </ItemDescription>
                    </ItemContent>
                    <ItemActions>
                      {reviewPage ? (
                        onEditPage && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => {
                              onEditPage(row)
                            }}
                          >
                            Review page
                          </Button>
                        )
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant={
                            file || rows.length === 1 ? "default" : "outline"
                          }
                          disabled={busy || row.details.canva?.designId == null}
                          onClick={() => {
                            if (file) void download(row, file)
                            else void prepare(row)
                          }}
                        >
                          {preparing || downloading ? <Spinner /> : null}
                          {file && !downloading ? <DownloadIcon /> : null}
                          {actionLabel}
                        </Button>
                      )}
                    </ItemActions>
                    {error != null ? (
                      <Alert variant="destructive" className="basis-full">
                        <AlertCircleIcon />
                        <AlertDescription>{error}</AlertDescription>
                      </Alert>
                    ) : null}
                  </Item>
                </li>
              )
            })}
          </ul>
        </ResponsiveModal.Body>

        <ResponsiveModal.Footer className="flex-wrap">
          <p role="status" className="mr-auto text-sm text-muted-foreground">
            {rows.length > 1
              ? `${String(prepared.length)} of ${String(rows.length)} prepared${failed.length ? ` · ${String(failed.length)} need attention` : ""}`
              : null}
          </p>
          <ResponsiveModal.Close asChild>
            <Button type="button" variant="outline" disabled={busy}>
              Close
            </Button>
          </ResponsiveModal.Close>
          {rows.length > 1 && (remaining.length > 0 || batchRunning) ? (
            <Button
              type="button"
              disabled={busy}
              onClick={() => {
                void prepareRemaining()
              }}
            >
              {batchRunning ? <Spinner /> : null}
              {batchRunning
                ? "Preparing PDFs…"
                : prepared.length > 0 || failed.length > 0
                  ? "Prepare remaining PDFs"
                  : "Prepare all PDFs"}
            </Button>
          ) : null}
        </ResponsiveModal.Footer>
      </ResponsiveModal.Content>
    </ResponsiveModal.Root>
  )
}
