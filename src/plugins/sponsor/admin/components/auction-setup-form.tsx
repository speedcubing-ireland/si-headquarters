import { useState, type ReactNode } from "react"
import { ArrowRight, Send } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { FieldError, FieldGroup } from "@/components/ui/field"
import { Separator } from "@/components/ui/separator"
import { Spinner } from "@/components/ui/spinner"
import { auctionFrameworkLabel } from "@/convex/plugins/sponsor/lib/types"
import { formatDateTime } from "@/lib/format/dates"
import { formatCurrencyFromCents } from "../../lib/sponsorship-ui"
import {
  validateAuctionFormInputs,
  type AuctionEditorDraft,
  type AuctionSchedule,
  type ValidatedAuctionForm,
} from "../auction-editor-draft"
import type { ManagerSponsor } from "../manager-types"
import { AuctionFormFields, AuctionInviteFields } from "./auction-form-fields"

export function AuctionSetupForm({
  children,
  subjectName,
  draft,
  onDraftChange,
  activeSponsors,
  onSave,
  state,
  originalSchedule,
  dirty = true,
  blocked = false,
  needsWcaLink = false,
}: {
  children: ReactNode
  subjectName: string
  draft: AuctionEditorDraft
  onDraftChange: (patch: Partial<AuctionEditorDraft>) => void
  activeSponsors: ManagerSponsor[]
  onSave: (values: ValidatedAuctionForm, launch: boolean) => Promise<void>
  state: "new" | "draft" | "scheduled"
  originalSchedule?: AuctionSchedule
  dirty?: boolean
  blocked?: boolean
  needsWcaLink?: boolean
}) {
  const [review, setReview] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const validation = validateAuctionFormInputs(draft, originalSchedule)
  const invited = activeSponsors.filter((row) =>
    draft.invitedSponsorIds.includes(row.id)
  )
  const scheduled = state === "scheduled"
  const missingSponsor = invited.length !== draft.invitedSponsorIds.length
  const ready =
    subjectName.trim() !== "" && !blocked && !missingSponsor && validation.ok
  const submit = async (launch: boolean) => {
    if (!ready || saving) return
    setError(null)
    if ((launch || scheduled) && validation.values.endsAt <= Date.now()) {
      setError("Choose a closing time in the future.")
      setReview(false)
      return
    }
    setSaving(true)
    try {
      await onSave(validation.values, launch)
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not save this auction."
      )
    } finally {
      setSaving(false)
      setReview(false)
    }
  }
  const startNow = validation.ok && validation.values.startsAt <= Date.now()
  const canReview =
    ready && (!needsWcaLink || scheduled) && (!scheduled || dirty)
  return (
    <>
      <form
        onChange={() => {
          setError(null)
        }}
        onSubmit={(event) => {
          event.preventDefault()
          if (canReview) {
            setReview(true)
            setError(null)
          }
        }}
        className="grid items-start gap-4 @4xl/main:grid-cols-[minmax(0,1.7fr)_minmax(18rem,1fr)]"
      >
        <Card>
          <CardContent>
            <FieldGroup>
              {children}
              {!blocked ? (
                <>
                  <Separator />
                  <AuctionFormFields
                    draft={draft}
                    originalSchedule={originalSchedule}
                    onDraftChange={onDraftChange}
                  />
                </>
              ) : null}
            </FieldGroup>
          </CardContent>
        </Card>
        {!blocked ? (
          <Card>
            <CardContent className="space-y-3">
              <AuctionInviteFields
                draft={draft}
                onDraftChange={onDraftChange}
                activeSponsors={activeSponsors}
              />
              {missingSponsor ? (
                <FieldError>
                  Some invited sponsors are inactive.{" "}
                  <Button
                    type="button"
                    variant="link"
                    onClick={() => {
                      onDraftChange({
                        invitedSponsorIds: invited.map((row) => row.id),
                      })
                    }}
                  >
                    Remove inactive sponsors
                  </Button>
                </FieldError>
              ) : null}
              {error !== null ? <FieldError>{error}</FieldError> : null}
            </CardContent>
            <CardFooter className="flex-wrap justify-end gap-2">
              {!scheduled ? (
                <Button
                  type="button"
                  disabled={!dirty || !ready || saving}
                  variant={needsWcaLink ? "default" : "outline"}
                  onClick={() => void submit(false)}
                >
                  {saving && !review ? <Spinner /> : null}Save draft
                </Button>
              ) : null}
              {!needsWcaLink || scheduled ? (
                <Button type="submit" disabled={!canReview || saving}>
                  {scheduled ? "Review changes" : "Review auction"}
                  <ArrowRight />
                </Button>
              ) : null}
            </CardFooter>
          </Card>
        ) : null}
      </form>
      <Dialog
        open={review}
        onOpenChange={(open) => {
          if (!saving) setReview(open)
        }}
      >
        <DialogContent
          className="max-h-[90dvh] overflow-y-auto sm:max-w-[30rem]"
          showCloseButton={!saving}
        >
          <DialogHeader>
            <DialogTitle>{subjectName}</DialogTitle>
            <DialogDescription>
              {scheduled
                ? "These changes will apply to the scheduled auction."
                : startNow
                  ? "Bidding will open immediately. Sponsors will be emailed now."
                  : "Sponsors will be emailed now and again when bidding opens."}
            </DialogDescription>
          </DialogHeader>
          {validation.ok ? (
            <>
              <div className="space-y-1">
                <p className="font-medium">
                  {auctionFrameworkLabel(draft.framework)} ·{" "}
                  {formatCurrencyFromCents(validation.values.startPriceCents)}{" "}
                  minimum
                </p>
                <p>
                  Opens{" "}
                  {startNow
                    ? "now"
                    : formatDateTime(validation.values.startsAt)}
                </p>
                <p>Closes {formatDateTime(validation.values.endsAt)}</p>
              </div>
              <Separator />
              <div className="space-y-1">
                <p className="font-medium">
                  Invited sponsors ({invited.length})
                </p>
                <ul>
                  {invited.map((row) => (
                    <li key={row.id} className="wrap-anywhere">
                      {row.name} · {row.email}
                    </li>
                  ))}
                </ul>
              </div>
            </>
          ) : (
            <FieldError>{validation.error}</FieldError>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={saving}
              onClick={() => {
                setReview(false)
              }}
            >
              Back to editing
            </Button>
            <Button
              disabled={!canReview || saving}
              onClick={() => void submit(!scheduled)}
            >
              {saving ? <Spinner /> : scheduled ? null : <Send />}
              {scheduled
                ? "Save changes"
                : startNow
                  ? "Open and invite"
                  : "Schedule and invite"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
