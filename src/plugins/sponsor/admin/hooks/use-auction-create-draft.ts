import { useCallback, useEffect, useMemo, useState } from "react"
import type { ManagerSponsor } from "@/plugins/sponsor/admin/manager-types"
import {
  readAuctionDraftSchedule,
  type AuctionEditorDraft,
  type AuctionSchedule,
} from "@/plugins/sponsor/admin/auction-editor-draft"
import {
  parseDatetimeLocalInput,
  toDatetimeLocalInput,
} from "@/plugins/sponsor/lib/sponsorship-ui"

export interface AuctionDefaults {
  startDelayHours: number
  durationHours: number
}

export function computeEndFromStartMs(
  startMs: number,
  durationHours: number
): number {
  return startMs + durationHours * 60 * 60 * 1000
}

export function computeAuctionScheduleMs(
  now: number,
  defaults: AuctionDefaults
): { startsAt: number; endsAt: number } {
  const startsAt = now + defaults.startDelayHours * 60 * 60 * 1000
  return {
    startsAt,
    endsAt: computeEndFromStartMs(startsAt, defaults.durationHours),
  }
}

export function shiftAuctionStart(
  draft: Pick<AuctionEditorDraft, "startsAtInput" | "endsAtInput">,
  startsAtInput: string,
  original?: AuctionSchedule
) {
  if (startsAtInput === draft.startsAtInput) return { startsAtInput }
  const { startsAt: start, endsAt: end } = readAuctionDraftSchedule(
    draft,
    original
  )
  const next = parseDatetimeLocalInput(startsAtInput)
  if (start === null || end === null || next === null || end <= start)
    return { startsAtInput }
  return {
    startsAtInput,
    endsAtInput: toDatetimeLocalInput(new Date(next + (end - start))),
  }
}

function initialCreateDraft(defaults: AuctionDefaults): AuctionEditorDraft {
  const { startsAt, endsAt } = computeAuctionScheduleMs(Date.now(), defaults)
  return {
    framework: "first_sealed",
    startsAtInput: toDatetimeLocalInput(new Date(startsAt)),
    endsAtInput: toDatetimeLocalInput(new Date(endsAt)),
    startPriceEuros: "100",
    invitedSponsorIds: [],
    isCustomOffering: false,
    customOfferingName: "",
    customOfferingDescriptionMarkdown: "",
  }
}

export function useAuctionCreateDraft(
  activeSponsors: ManagerSponsor[],
  defaults: AuctionDefaults | null
) {
  const [draft, setDraft] = useState<AuctionEditorDraft>(() =>
    initialCreateDraft(defaults ?? { startDelayHours: 1, durationHours: 1 })
  )
  const [hasEditedInvites, setHasEditedInvites] = useState(false)
  const [hasEditedSchedule, setHasEditedSchedule] = useState(false)

  // Re-seed schedule once settings arrive from Convex, if user hasn't touched them yet.
  useEffect(() => {
    if (defaults === null || hasEditedSchedule) return
    const { startsAt, endsAt } = computeAuctionScheduleMs(Date.now(), defaults)
    setDraft((current) => ({
      ...current,
      startsAtInput: toDatetimeLocalInput(new Date(startsAt)),
      endsAtInput: toDatetimeLocalInput(new Date(endsAt)),
    }))
  }, [defaults, hasEditedSchedule])

  const defaultInvitedSponsorIds = useMemo(
    () => activeSponsors.map((sponsor) => sponsor.id),
    [activeSponsors]
  )

  const effectiveDraft = useMemo<AuctionEditorDraft>(
    () =>
      hasEditedInvites
        ? draft
        : { ...draft, invitedSponsorIds: defaultInvitedSponsorIds },
    [draft, hasEditedInvites, defaultInvitedSponsorIds]
  )

  const onDraftChange = useCallback((patch: Partial<AuctionEditorDraft>) => {
    if (patch.invitedSponsorIds !== undefined) setHasEditedInvites(true)
    if (patch.startsAtInput !== undefined || patch.endsAtInput !== undefined) {
      setHasEditedSchedule(true)
    }
    setDraft((current) => ({ ...current, ...patch }))
  }, [])

  return { draft: effectiveDraft, onDraftChange }
}
