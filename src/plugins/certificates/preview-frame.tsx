import { useAction } from "convex/react"
import { ImageOffIcon } from "lucide-react"
import { useEffect, useState } from "react"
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
}: {
  integrationId: Id<"taskIntegrations">
  pageNumber: number
  thumbnailUrl: string | null
  name: string
}) {
  const refreshThumbnail = useAction(api.plugins.canva.links.refreshThumbnail)
  const [attempt, setAttempt] = useState(0)
  const [image, setImage] = useState<string | false | null>(thumbnailUrl)

  useEffect(() => {
    if (attempt === 0 && thumbnailUrl !== null) return
    let active = true
    void refreshThumbnail({ id: integrationId, pageNumber })
      .then((result) => {
        if (active) setImage(result.success ? result.thumbnailUrl : false)
      })
      .catch(() => {
        if (active) setImage(false)
      })
    return () => {
      active = false
    }
  }, [attempt, integrationId, pageNumber, refreshThumbnail, thumbnailUrl])

  if (typeof image === "string")
    return (
      <img
        src={image}
        alt={`${name} certificate, page ${String(pageNumber)}`}
        className="max-h-full max-w-full object-contain"
        onError={() => {
          setImage(false)
        }}
      />
    )

  if (image === null)
    return <Spinner aria-label="Loading certificate preview" />

  return (
    <div className="grid justify-items-center gap-2">
      <ImageOffIcon aria-hidden className="size-5" />
      <p>Preview unavailable for page {pageNumber}</p>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => {
          setImage(null)
          setAttempt((value) => value + 1)
        }}
      >
        Retry preview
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
}: {
  name: string
  details: Details
  pageNumber: number
  overrideThumbnailUrl: string | null
  loading: boolean
}) {
  const { canva } = details
  if (canva?.url == null) return null

  return (
    <div className="grid aspect-[1.414/1] place-items-center overflow-hidden rounded-lg border bg-muted p-3 text-center text-sm text-muted-foreground">
      {loading ? (
        <Spinner aria-label="Loading certificate preview" />
      ) : (
        <CanvaPagePreview
          key={`${canva.id}:${canva.designId ?? ""}:${String(pageNumber)}`}
          integrationId={canva.id}
          pageNumber={pageNumber}
          thumbnailUrl={overrideThumbnailUrl}
          name={name}
        />
      )}
    </div>
  )
}
