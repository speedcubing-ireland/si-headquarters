import { useAction } from "convex/react"
import { ImageOffIcon } from "lucide-react"
import { useEffect, useState, useRef } from "react"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import type { Details } from "./board"

function CanvaPagePreview({
  integrationId,
  pageNumber,
  thumbnailUrl,
  name,
  openDetails,
  pageId,
}: {
  integrationId: Id<"taskIntegrations">
  pageNumber: number
  thumbnailUrl: string | null
  name: string
  openDetails?: () => void
  pageId?: string
}) {
  const refreshThumbnail = useAction(api.plugins.canva.links.refreshThumbnail)
  const [attempt, setAttempt] = useState(0)
  const [image, setImage] = useState<string | false | null>(thumbnailUrl)

  useEffect(() => {
    if (attempt === 0 && thumbnailUrl !== null) return
    let active = true
    void refreshThumbnail({ id: integrationId, pageNumber, pageId })
      .then((result) => {
        if (active) setImage(result.success ? result.thumbnailUrl : false)
      })
      .catch(() => {
        if (active) setImage(false)
      })
    return () => {
      active = false
    }
  }, [
    attempt,
    integrationId,
    pageId,
    pageNumber,
    refreshThumbnail,
    thumbnailUrl,
  ])

  if (typeof image === "string") {
    const artwork = (
      <img
        src={image}
        alt={`${name} certificate, page ${String(pageNumber)}`}
        className="size-full object-contain"
        onError={() => {
          setImage(false)
        }}
      />
    )
    return openDetails ? (
      <button
        type="button"
        className="size-full cursor-zoom-in"
        onClick={openDetails}
      >
        {artwork}
      </button>
    ) : (
      artwork
    )
  }

  if (image === null)
    return <Spinner aria-label="Loading certificate preview" />

  return (
    <div className="grid justify-items-center gap-2">
      <Button
        type="button"
        aria-label={`Retry preview for ${name}`}
        variant="ghost"
        size="sm"
        onClick={() => {
          setImage(null)
          setAttempt((value) => value + 1)
        }}
      >
        <ImageOffIcon aria-hidden /> Retry
      </Button>
    </div>
  )
}

export function CertificatePreviewFrame({
  name,
  details,
  pageNumber,
  overrideThumbnailUrl,
  loading,
  savedPageId,
  openDetails,
}: {
  name: string
  details: Details
  pageNumber: number
  overrideThumbnailUrl?: string | null
  loading?: boolean
  savedPageId?: string | null
  openDetails?: () => void
}) {
  const { canva } = details
  const frame = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(savedPageId === undefined)
  useEffect(() => {
    if (visible || !frame.current) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setVisible(true)
      },
      { rootMargin: "200px" }
    )
    observer.observe(frame.current)
    return () => {
      observer.disconnect()
    }
  }, [visible])
  if (canva?.url == null) return null

  return (
    <div
      ref={frame}
      className="grid aspect-[1.414/1] w-full grid-cols-1 grid-rows-1 place-items-center overflow-hidden rounded-md bg-muted p-2 text-center text-sm text-muted-foreground"
    >
      {!visible || loading === true ? (
        <Spinner aria-label="Loading certificate preview" />
      ) : (
        <CanvaPagePreview
          key={`${canva.id}:${canva.designId ?? ""}:${String(pageNumber)}:${details.pdfPageId ?? ""}:${overrideThumbnailUrl ?? ""}`}
          integrationId={canva.id}
          pageNumber={pageNumber}
          thumbnailUrl={overrideThumbnailUrl ?? null}
          openDetails={openDetails}
          pageId={savedPageId ?? undefined}
          name={name}
        />
      )}
    </div>
  )
}
