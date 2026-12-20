import { useAction, useMutation } from "convex/react"
import { ExternalLinkIcon, FileDownIcon } from "lucide-react"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { unknownErrorMessage } from "@/convex/integrations/errorPayload"
import { target, type CompleteRow } from "./board"
import { CertificatePreviewFrame } from "./preview-frame"

interface DesignPage {
  id: string | null
  pageNumber: number
  thumbnailUrl: string | null
}

export function CertificateArtwork({
  projectId,
  row,
  editable,
  onExportPdf,
}: {
  projectId: Id<"projects">
  row: CompleteRow
  editable: boolean
  onExportPdf: () => void
}) {
  const { canva, pdfPage, pdfPageId } = row.details
  const getPages = useAction(api.plugins.canva.exports.getDesignPages)
  const setPdfPage = useMutation(api.plugins.certificates.mutations.setPdfPage)
  const [pages, setPages] = useState<DesignPage[]>()
  const [draft, setDraft] = useState<number>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const integrationId = canva?.id

  useEffect(() => {
    if (!editable || integrationId === undefined) return
    let active = true
    void getPages({ id: integrationId })
      .then((result) => {
        if (active) setPages(result.success ? result.pages : [])
      })
      .catch(() => {
        if (active) setPages([])
      })
    return () => {
      active = false
    }
  }, [editable, getPages, integrationId])

  if (canva?.url == null) return null
  const loading = editable && pages === undefined
  const number = draft ?? pdfPage
  const page = pages?.find((item) => item.pageNumber === number)
  const replaced =
    number === pdfPage && pdfPageId !== null && page?.id !== pdfPageId
  const valid = page !== undefined && (pdfPageId === null || page.id !== null)
  const dirty =
    number !== pdfPage || replaced || (pdfPageId === null && page?.id != null)

  async function savePage() {
    if (!page || !valid || saving) return
    setSaving(true)
    setError(null)
    try {
      await setPdfPage({
        projectId,
        item: target(row),
        pageNumber: page.pageNumber,
        pageId: page.id ?? undefined,
      })
      setDraft(undefined)
    } catch (caught) {
      setError(unknownErrorMessage(caught, { includeConvexError: true }))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <CertificatePreviewFrame
        name={row.name}
        details={row.details}
        pageNumber={number}
        overrideThumbnailUrl={page?.thumbnailUrl}
        loading={loading}
      />
      {editable && pages !== undefined && pages.length > 0 ? (
        <Field>
          <FieldLabel htmlFor="certificate-pdf-page">PDF page</FieldLabel>
          <div className="flex items-center gap-2">
            <NativeSelect
              id="certificate-pdf-page"
              value={number}
              disabled={saving}
              onChange={(event) => {
                setDraft(Number(event.target.value))
                setError(null)
              }}
            >
              {!page ? (
                <NativeSelectOption value={number} disabled>
                  Page {number} (unavailable)
                </NativeSelectOption>
              ) : null}
              {pages.map((item) => (
                <NativeSelectOption
                  key={item.pageNumber}
                  value={item.pageNumber}
                >
                  Page {item.pageNumber}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            {dirty && valid ? (
              <Button
                size="sm"
                disabled={saving}
                onClick={() => {
                  void savePage()
                }}
              >
                {saving ? "Saving…" : "Save page"}
              </Button>
            ) : null}
          </div>
          {!valid ? (
            <FieldError>Choose a page Canva can verify.</FieldError>
          ) : replaced ? (
            <FieldError>
              The artwork on this page changed. Check the preview before saving.
            </FieldError>
          ) : null}
          <FieldError>{error}</FieldError>
        </Field>
      ) : (
        <p className="text-sm text-muted-foreground">
          PDF page {pdfPage}
          {editable && !loading ? " · Couldn’t load the page list" : null}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {editable ? (
          <Button
            size="sm"
            disabled={
              loading ||
              saving ||
              (pages !== undefined && pages.length > 0 && (dirty || !valid))
            }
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
    </>
  )
}
