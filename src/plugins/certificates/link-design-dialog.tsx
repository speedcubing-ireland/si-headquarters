import { useAction } from "convex/react"
import { useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ResponsiveModal } from "@/components/ui/responsive-modal"
import { Spinner } from "@/components/ui/spinner"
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
    <ResponsiveModal.Root
      open
      onOpenChange={(open) => {
        if (!open && pending === null) close()
      }}
    >
      <ResponsiveModal.Content
        desktopClassName="sm:max-w-md"
        showCloseButton={pending === null}
      >
        <ResponsiveModal.Form
          onSubmit={(event) => {
            event.preventDefault()
            if (candidate) {
              void onLink()
            } else if (url.trim() !== "") {
              void onValidate()
            }
          }}
        >
          <ResponsiveModal.Header>
            <ResponsiveModal.Title>Link Canva design</ResponsiveModal.Title>
            <ResponsiveModal.Description>
              Paste an existing Canva design URL for{" "}
              <span className="font-medium text-foreground">
                {competitionName}
              </span>
              .
            </ResponsiveModal.Description>
          </ResponsiveModal.Header>

          <ResponsiveModal.Body>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="canva-design-url">
                  Canva design URL
                </FieldLabel>
                <Input
                  id="canva-design-url"
                  placeholder="https://www.canva.com/design/..."
                  value={url}
                  disabled={pending !== null}
                  onChange={(event) => {
                    setUrl(event.target.value)
                    setCandidate(null)
                    setError(null)
                  }}
                />
              </Field>

              {candidate ? (
                <div className="grid gap-2 rounded-lg border bg-muted/25 p-3">
                  <div className="grid gap-0.5">
                    <p className="text-sm font-medium">{candidate.title}</p>
                    <p className="truncate font-mono text-xs text-muted-foreground">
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

              <FieldError>{error}</FieldError>
            </FieldGroup>
          </ResponsiveModal.Body>

          <ResponsiveModal.Footer>
            <ResponsiveModal.Close asChild>
              <Button
                type="button"
                variant="outline"
                disabled={pending !== null}
              >
                Cancel
              </Button>
            </ResponsiveModal.Close>
            {candidate ? (
              <Button type="submit" disabled={pending !== null}>
                {pending === "link" ? <Spinner /> : null}
                {pending === "link" ? "Linking…" : "Link design"}
              </Button>
            ) : (
              <Button
                type="submit"
                disabled={url.trim() === "" || pending !== null}
              >
                {pending === "validate" ? <Spinner /> : null}
                {pending === "validate" ? "Checking…" : "Check link"}
              </Button>
            )}
          </ResponsiveModal.Footer>
        </ResponsiveModal.Form>
      </ResponsiveModal.Content>
    </ResponsiveModal.Root>
  )
}
