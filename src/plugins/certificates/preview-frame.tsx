import { useAction } from "convex/react"
import {
  AlertTriangleIcon,
  AwardIcon,
  ImageOffIcon,
  RefreshCwIcon,
} from "lucide-react"
import { useCallback, useEffect, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { cn } from "@/lib/utils"
import type { Details } from "./board"

const THUMBNAIL_RETRY_AFTER_MS = 60 * 1000

type ThumbnailState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; url: string; refreshAt: number }

function SheetCropMarks() {
  return (
    <div aria-hidden className="pointer-events-none absolute -inset-1.5">
      <span className="absolute top-0 left-0 size-2 border-t border-l border-muted-foreground/35" />
      <span className="absolute top-0 right-0 size-2 border-t border-r border-muted-foreground/35" />
      <span className="absolute bottom-0 left-0 size-2 border-b border-l border-muted-foreground/35" />
      <span className="absolute right-0 bottom-0 size-2 border-r border-b border-muted-foreground/35" />
    </div>
  )
}

function LiveCanvaImage({
  integrationId,
  pageNumber,
  overrideThumbnailUrl,
  alt,
  compact = false,
}: {
  integrationId: Id<"taskIntegrations">
  pageNumber: number
  overrideThumbnailUrl?: string | null
  alt: string
  compact?: boolean
}) {
  const loadThumbnail = useAction(api.plugins.canva.links.refreshThumbnail)
  const [thumbnail, setThumbnail] = useState<ThumbnailState>({
    status: "loading",
  })

  const refresh = useCallback(async () => {
    const result = await loadThumbnail({
      id: integrationId,
      pageNumber,
    }).catch(() => null)
    if (result?.success === true) {
      setThumbnail({
        status: "ready",
        url: result.thumbnailUrl,
        refreshAt: Date.now() + result.refreshAfterMs,
      })
      return
    }
    setThumbnail((current) =>
      current.status === "ready"
        ? { ...current, refreshAt: Date.now() + THUMBNAIL_RETRY_AFTER_MS }
        : { status: "error" }
    )
  }, [integrationId, pageNumber, loadThumbnail])

  useEffect(() => {
    if (overrideThumbnailUrl != null) return
    void refresh()
  }, [overrideThumbnailUrl, refresh])

  const refreshAt =
    overrideThumbnailUrl == null && thumbnail.status === "ready"
      ? thumbnail.refreshAt
      : null
  useEffect(() => {
    if (refreshAt === null) return
    const timer = window.setTimeout(
      () => {
        void refresh()
      },
      Math.max(0, refreshAt - Date.now())
    )
    return () => {
      window.clearTimeout(timer)
    }
  }, [refresh, refreshAt])

  const displayUrl =
    overrideThumbnailUrl ??
    (thumbnail.status === "ready" ? thumbnail.url : null)

  if (displayUrl !== null) {
    return (
      <img
        src={displayUrl}
        alt={alt}
        className={cn(
          "transition-transform duration-300",
          compact
            ? "size-full object-cover"
            : "max-h-full max-w-full rounded-[3px] object-contain shadow-md ring-1 ring-black/10 group-hover/cert:scale-[1.02] dark:ring-white/10"
        )}
        onError={() => {
          setThumbnail({ status: "error" })
        }}
      />
    )
  }

  if (compact) {
    return (
      <div className="grid size-full place-items-center text-muted-foreground">
        {thumbnail.status === "loading" ? (
          <Spinner className="size-3.5" />
        ) : (
          <ImageOffIcon className="size-3.5" />
        )}
      </div>
    )
  }

  return (
    <div className="flex size-full flex-col items-center justify-center gap-1.5 text-muted-foreground">
      {thumbnail.status === "loading" ? (
        <>
          <Spinner className="size-4" />
          <span className="text-[11px]">Loading preview…</span>
        </>
      ) : (
        <>
          <ImageOffIcon className="size-5 opacity-55" />
          <span className="text-xs">Preview unavailable</span>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={(event) => {
              event.stopPropagation()
              setThumbnail({ status: "loading" })
              void refresh()
            }}
          >
            <RefreshCwIcon />
            Retry
          </Button>
        </>
      )}
    </div>
  )
}

export function CertificatePreviewFrame({
  name,
  details,
  compact = false,
  overlaySpace = false,
  pageNumber,
  overrideThumbnailUrl,
  className,
  children,
}: {
  name: string
  details: Details | null
  compact?: boolean
  overlaySpace?: boolean
  pageNumber?: number
  overrideThumbnailUrl?: string | null
  className?: string
  children?: ReactNode
}) {
  const canva = details?.canva ?? null
  const isRunning = canva?.status === "running"
  const isError = canva?.status === "error"
  const resolvedPage = pageNumber ?? details?.pdfPage ?? 1

  const emptyHeadline =
    details?.designStatus === "cancelled"
      ? "Design cancelled"
      : details?.designStatus === "done"
        ? "Manual design complete"
        : details === null
          ? "Missing template steps"
          : "No artwork yet"

  return (
    <div
      className={cn(
        "relative overflow-hidden bg-muted/35",
        compact
          ? "h-9 w-13 shrink-0 rounded-[5px] border"
          : "aspect-[1.414/1] w-full border-b",
        className
      )}
    >
      {canva?.url != null ? (
        <div
          className={cn(
            "flex size-full items-center justify-center bg-[radial-gradient(circle_at_50%_40%,var(--color-muted)_0%,transparent_80%)]",
            !compact && (overlaySpace ? "px-4 pt-10 pb-4" : "p-4")
          )}
        >
          <LiveCanvaImage
            integrationId={canva.id}
            pageNumber={resolvedPage}
            overrideThumbnailUrl={overrideThumbnailUrl}
            alt={`${name} certificate preview (page ${String(resolvedPage)})`}
            compact={compact}
          />
        </div>
      ) : isRunning ? (
        <div className="flex size-full flex-col items-center justify-center gap-2 text-amber-700 dark:text-amber-400">
          <Spinner className={compact ? "size-3.5" : "size-5"} />
          {!compact ? (
            <span className="text-xs font-medium">Creating in Canva…</span>
          ) : null}
        </div>
      ) : isError ? (
        <div className="flex size-full flex-col items-center justify-center gap-1 bg-destructive/5 px-4 text-center text-destructive">
          <AlertTriangleIcon className={compact ? "size-3.5" : "size-5"} />
          {!compact ? (
            <>
              <span className="text-xs font-medium">Generation failed</span>
              {canva.message !== null && canva.message !== "" ? (
                <span className="line-clamp-2 text-[11px] opacity-80">
                  {canva.message}
                </span>
              ) : null}
            </>
          ) : null}
        </div>
      ) : compact ? (
        <div className="grid size-full place-items-center text-muted-foreground/45">
          <AwardIcon className="size-3.5" />
        </div>
      ) : (
        <div
          className={cn(
            "flex size-full items-center justify-center bg-[radial-gradient(circle_at_50%_45%,var(--color-muted)_0%,transparent_78%)]",
            overlaySpace ? "px-6 pt-10 pb-5" : "p-6"
          )}
        >
          <div className="relative flex aspect-[1.414/1] h-full max-w-full flex-col items-center justify-center gap-2 rounded-[4px] border border-dashed border-muted-foreground/25 bg-background/45 px-4 text-center shadow-xs transition-colors group-hover/cert:border-muted-foreground/40">
            <SheetCropMarks />
            <div className="grid size-8 place-items-center rounded-full bg-muted/80 text-muted-foreground/70 ring-1 ring-border/70">
              <AwardIcon className="size-4" />
            </div>
            <div className="grid gap-1">
              <span className="text-[11px] leading-none font-medium text-foreground/75">
                {emptyHeadline}
              </span>
              <span
                aria-hidden
                className="mx-auto h-px w-10 rounded-full bg-muted-foreground/20"
              />
              {details &&
              details.designStatus !== "cancelled" &&
              details.designStatus !== "done" ? (
                <span className="text-[10px] leading-none text-muted-foreground/75">
                  A4 landscape · Canva
                </span>
              ) : null}
            </div>
          </div>
        </div>
      )}
      {children}
    </div>
  )
}
