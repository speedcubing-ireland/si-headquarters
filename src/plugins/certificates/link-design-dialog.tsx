import { useAction } from "convex/react"
import { Link2Icon } from "lucide-react"
import { useState } from "react"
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
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { unknownErrorMessage } from "@/convex/integrations/errorPayload"

interface Candidate {
  designId: string
  designUrl: string
  title: string
  thumbnailUrl?: string
}

export function LinkDesignDialog({
  integrationId,
  competitionName,
  close,
}: {
  integrationId: Id<"taskIntegrations">
  competitionName: string
  close: () => void
}) {
  const validateDesign = useAction(api.plugins.canva.links.validateDesign)
  const linkDesign = useAction(api.plugins.canva.links.linkDesign)
  const [url, setUrl] = useState("")
  const [candidate, setCandidate] = useState<Candidate | null>(null)
  const [pending, setPending] = useState<"validate" | "link" | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function onValidate() {
    setPending("validate")
    setError(null)
    setCandidate(null)
    try {
      setCandidate(
        await validateDesign({ id: integrationId, designUrl: url.trim() })
      )
    } catch (caught) {
      setError(unknownErrorMessage(caught, { includeConvexError: true }))
    } finally {
      setPending(null)
    }
  }

  async function onLink() {
    if (!candidate) return
    setPending("link")
    setError(null)
    try {
      await linkDesign({ id: integrationId, designUrl: candidate.designUrl })
      toast.success(`Linked Canva design to ${competitionName}`)
      close()
    } catch (caught) {
      setError(unknownErrorMessage(caught, { includeConvexError: true }))
    } finally {
      setPending(null)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && pending === null) close()
      }}
    >
      <DialogContent
        className="gap-0 p-0 sm:max-w-md"
        showCloseButton={pending === null}
      >
        <DialogHeader className="gap-1 border-b px-5 py-4 pr-12">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Link2Icon className="size-4 text-primary" />
            Link Canva design
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Paste an existing Canva design URL for{" "}
            <span className="font-medium text-foreground">
              {competitionName}
            </span>
            .
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 p-5">
          <Input
            placeholder="https://www.canva.com/design/..."
            value={url}
            disabled={pending !== null}
            onChange={(event) => {
              setUrl(event.target.value)
              setCandidate(null)
              setError(null)
            }}
          />
          {candidate ? (
            <div className="grid gap-2 rounded-lg border bg-muted/25 p-3">
              <div className="grid gap-0.5">
                <p className="text-sm font-medium">{candidate.title}</p>
                <p className="truncate font-mono text-[11px] text-muted-foreground">
                  {candidate.designId}
                </p>
              </div>
              {candidate.thumbnailUrl !== undefined ? (
                <div className="flex justify-center rounded-md border bg-background p-2">
                  <img
                    className="max-h-44 w-auto object-contain"
                    src={candidate.thumbnailUrl}
                    alt={candidate.title}
                  />
                </div>
              ) : null}
            </div>
          ) : null}
          {error !== null ? (
            <p
              role="alert"
              className="rounded-md border border-destructive/25 bg-destructive/10 px-2.5 py-2 text-xs text-destructive"
            >
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter className="gap-2 border-t bg-muted/20 px-5 py-3">
          <DialogClose asChild>
            <Button variant="outline" disabled={pending !== null}>
              Cancel
            </Button>
          </DialogClose>
          {candidate ? (
            <Button
              disabled={pending !== null}
              onClick={() => {
                void onLink()
              }}
            >
              {pending === "link" ? "Linking…" : "Link design"}
            </Button>
          ) : (
            <Button
              disabled={url.trim() === "" || pending !== null}
              onClick={() => {
                void onValidate()
              }}
            >
              {pending === "validate" ? "Checking…" : "Check link"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
