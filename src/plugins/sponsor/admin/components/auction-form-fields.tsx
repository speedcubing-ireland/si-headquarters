import { AuctionDateTimeField } from "./auction-date-time-field"
import { useId } from "react"
import { organisationConfig } from "@/config/lib/organisation"
import { Link } from "@tanstack/react-router"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldSet,
  FieldLegend,
} from "@/components/ui/field"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type { ManagerSponsor } from "../manager-types"
import {
  readAuctionDraftSchedule,
  type AuctionEditorDraft,
  type AuctionSchedule,
} from "../auction-editor-draft"
import {
  computeAuctionScheduleMs,
  computeEndFromStartMs,
  shiftAuctionStart,
} from "../hooks/use-auction-create-draft"
import {
  SPONSORSHIP_AUCTION_FRAMEWORKS,
  auctionFrameworkLabel,
} from "@/convex/plugins/sponsor/lib/types"
import {
  formatAuctionDuration,
  currencyInputLabel,
  formatCurrencyFromCents,
  isSponsorshipFramework,
  toDatetimeLocalInput,
} from "../../lib/sponsorship-ui"
import { useAuctionSettings } from "../../hooks/use-sponsorship"

interface AuctionFieldProps {
  draft: AuctionEditorDraft
  onDraftChange: (patch: Partial<AuctionEditorDraft>) => void
}

function hoursLabel(hours: number) {
  return hours === 1
    ? "1 hour"
    : hours % 24 === 0
      ? hours === 24
        ? "1 day"
        : `${String(hours / 24)} days`
      : `${String(hours)} hours`
}

const formatSummary = {
  first_sealed: "The winner pays their bid. Only the final price is shared.",
  vickrey:
    "Bids stay hidden. The winner pays the second-highest bid, or the minimum if bidding alone.",
  ebay_proxy: "Sponsors see the current price and can set a private maximum.",
}

export function AuctionFormFields({
  draft,
  onDraftChange,
  originalSchedule,
}: AuctionFieldProps & { originalSchedule?: AuctionSchedule }) {
  const id = useId()
  const { settings } = useAuctionSettings()
  const { startsAt: start, endsAt: end } = readAuctionDraftSchedule(
    draft,
    originalSchedule
  )
  const invalidWindow = start !== null && end !== null && end <= start
  const invalidPrice = Number(draft.startPriceEuros) < 1
  return (
    <FieldGroup>
      <FieldSet>
        <div className="grid gap-3 @xl/main:grid-cols-2">
          <Field>
            <FieldLabel htmlFor={id + "-format"}>Auction type</FieldLabel>
            <Select
              value={draft.framework}
              onValueChange={(value) => {
                if (isSponsorshipFramework(value))
                  onDraftChange({ framework: value })
              }}
            >
              <SelectTrigger id={id + "-format"}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SPONSORSHIP_AUCTION_FRAMEWORKS.map((value) => (
                  <SelectItem key={value} value={value}>
                    {auctionFrameworkLabel(value)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field data-invalid={invalidPrice}>
            <FieldLabel htmlFor={id + "-price"}>
              {currencyInputLabel("Minimum bid")}
            </FieldLabel>
            <Input
              id={id + "-price"}
              type="number"
              min="1"
              step="0.01"
              aria-invalid={invalidPrice}
              value={draft.startPriceEuros}
              onChange={(event) => {
                onDraftChange({ startPriceEuros: event.target.value })
              }}
              required
            />
            {invalidPrice ? (
              <FieldError>
                Enter at least {formatCurrencyFromCents(100)}.
              </FieldError>
            ) : null}
          </Field>
        </div>
        <FieldDescription>{formatSummary[draft.framework]}</FieldDescription>
      </FieldSet>
      <FieldSet>
        <div className="grid gap-3 @xl/main:grid-cols-2">
          <AuctionDateTimeField
            label="Bidding opens"
            value={draft.startsAtInput}
            invalid={start === null}
            onChange={(value) => {
              onDraftChange(shiftAuctionStart(draft, value, originalSchedule))
            }}
          >
            {settings ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const { startsAt } = computeAuctionScheduleMs(
                    Date.now(),
                    settings
                  )
                  onDraftChange(
                    shiftAuctionStart(
                      draft,
                      toDatetimeLocalInput(new Date(startsAt)),
                      originalSchedule
                    )
                  )
                }}
              >
                Set to start in {hoursLabel(settings.startDelayHours)}
              </Button>
            ) : null}
          </AuctionDateTimeField>
          <AuctionDateTimeField
            label="Bidding closes"
            value={draft.endsAtInput}
            invalid={end === null || invalidWindow}
            onChange={(value) => {
              onDraftChange({ endsAtInput: value })
            }}
          >
            {settings ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={start === null}
                onClick={() => {
                  if (start !== null)
                    onDraftChange({
                      endsAtInput: toDatetimeLocalInput(
                        new Date(
                          computeEndFromStartMs(start, settings.durationHours)
                        )
                      ),
                    })
                }}
              >
                Set to close {hoursLabel(settings.durationHours)} after opening
              </Button>
            ) : null}
          </AuctionDateTimeField>
        </div>
        {start === null || end === null ? (
          <FieldError>Enter valid opening and closing times.</FieldError>
        ) : invalidWindow ? (
          <FieldError>Choose a closing time after bidding opens.</FieldError>
        ) : (
          <FieldDescription>
            {organisationConfig.regional.timeZoneLabel} time · Bidding lasts{" "}
            {formatAuctionDuration(end - start)}
          </FieldDescription>
        )}
      </FieldSet>
    </FieldGroup>
  )
}

export function AuctionInviteFields({
  draft,
  onDraftChange,
  activeSponsors,
}: AuctionFieldProps & { activeSponsors: ManagerSponsor[] }) {
  const checkboxId = useId()
  const ids = new Set(draft.invitedSponsorIds)
  const count = activeSponsors.filter((row) => ids.has(row.id)).length
  const all = count === activeSponsors.length
  return (
    <FieldSet>
      <FieldLegend>Invite sponsors</FieldLegend>
      {!activeSponsors.length ? (
        <FieldDescription>
          <Link to="/plugins/sponsorship" search={{ tab: "sponsors" }}>
            Add an active sponsor
          </Link>{" "}
          to send invitations.
        </FieldDescription>
      ) : (
        <>
          {activeSponsors.length > 1 ? (
            <div className="flex items-center justify-between gap-2">
              <FieldDescription aria-live="polite">
                {count} of {activeSponsors.length} selected
              </FieldDescription>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  onDraftChange({
                    invitedSponsorIds: all
                      ? []
                      : activeSponsors.map((row) => row.id),
                  })
                }}
              >
                {all ? "Clear all" : "Select all"}
              </Button>
            </div>
          ) : null}
          <FieldGroup className="gap-2">
            {activeSponsors.map((row) => {
              const id = checkboxId + row.id
              return (
                <FieldLabel key={row.id} htmlFor={id}>
                  <Field orientation="horizontal">
                    <Checkbox
                      id={id}
                      checked={ids.has(row.id)}
                      onCheckedChange={(checked) => {
                        onDraftChange({
                          invitedSponsorIds:
                            checked === true
                              ? [...draft.invitedSponsorIds, row.id]
                              : draft.invitedSponsorIds.filter(
                                  (item) => item !== row.id
                                ),
                        })
                      }}
                    />
                    {row.name}
                  </Field>
                </FieldLabel>
              )
            })}
          </FieldGroup>
          {count === 0 ? (
            <FieldError>Select at least one sponsor.</FieldError>
          ) : null}
        </>
      )}
    </FieldSet>
  )
}
