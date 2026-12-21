import { ArrowLeft } from "lucide-react"
import { useMemo, useState } from "react"
import { useSearch } from "@tanstack/react-router"
import { toast } from "sonner"
import { Page, PAGE_CONTENT_PADDING_SCROLL } from "@/components/layout/page"
import { Button } from "@/components/ui/button"
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert"
import { SponsorInlineLoading } from "../../components/sponsor-ui"
import { AbilityRouteGuard } from "@/features/auth"
import type { Id } from "@/convex/_generated/dataModel"
import {
  applyAuctionSubjectDraftPatch,
  buildAuctionSubjectInput,
  emptyAuctionSubjectDraft,
  type AuctionSubjectDraft,
} from "@/plugins/sponsor/admin/auction-subject-draft"
import { AuctionSetupForm } from "../components/auction-setup-form"
import { AuctionSubjectPicker } from "../components/auction-subject-picker"
import { AuctionPanelHistory } from "@/plugins/sponsor/admin/components/auction-panel-history"
import type { ValidatedAuctionForm } from "@/plugins/sponsor/admin/auction-editor-draft"
import {
  findExistingAuction,
  filterPreviousClosedAuctionsForSubject,
  groupUnsponsoredCompetitionsByPhase,
} from "@/plugins/sponsor/admin/sponsorship-admin-derivations"
import { useAuctionCreateDraft } from "@/plugins/sponsor/admin/hooks/use-auction-create-draft"
import { useAuctionLifecycleActions } from "@/plugins/sponsor/admin/hooks/use-auction-lifecycle-actions"
import { useCompetitionOverrideRevert } from "@/plugins/sponsor/admin/hooks/use-competition-override-revert"
import { useSponsorshipEditorNavigation } from "@/plugins/sponsor/admin/use-sponsorship-admin-search"
import {
  useAuctionSettings,
  useSponsors,
  useSponsorshipAuctionMutations,
  useSponsorshipAuctionsForManager,
  useSponsorshipCompetitionsForManager,
} from "@/plugins/sponsor/hooks/use-sponsorship"

export function AuctionCreateRoute() {
  return (
    <AbilityRouteGuard
      action="access"
      subject="SponsorPortalAdmin"
      deniedMessage="Directors or Finance Team access is required."
      loadingMessage="Loading sponsorship admin…"
    >
      <AuctionCreateContent />
    </AbilityRouteGuard>
  )
}

function AuctionCreateContent() {
  const { openEditAuction, backToList, viewClosedAuction } =
    useSponsorshipEditorNavigation()
  const { competitionId: initialId } = useSearch({
    from: "/plugins/sponsorship_/auctions/new",
  })
  const { competitions, isLoading: loadingCompetitions } =
    useSponsorshipCompetitionsForManager()
  const { auctions, isLoading: loadingAuctions } =
    useSponsorshipAuctionsForManager()
  const { sponsors, isLoading: loadingSponsors } = useSponsors()
  const { settings: auctionDefaults } = useAuctionSettings()
  const { createAuction } = useSponsorshipAuctionMutations()
  const { launch } = useAuctionLifecycleActions()
  const { busyCompetitionId, onRevertCompetitionSponsorOverride } =
    useCompetitionOverrideRevert()

  const [selection, setSelection] = useState<AuctionSubjectDraft | null>(null)
  const subjectDraft = selection ?? {
    ...emptyAuctionSubjectDraft,
    hqCompetitionId:
      competitions.find((row) => row.id === initialId)?.id ?? null,
  }

  const activeSponsors = useMemo(
    () => sponsors.filter((sponsor) => sponsor.active),
    [sponsors]
  )
  const { draft, onDraftChange } = useAuctionCreateDraft(
    activeSponsors,
    auctionDefaults
  )
  const sponsorById = useMemo(
    () => new Map(sponsors.map((sponsor) => [sponsor.id, sponsor])),
    [sponsors]
  )
  const competitionById = useMemo(
    () =>
      new Map(competitions.map((competition) => [competition.id, competition])),
    [competitions]
  )
  const competitionIdByString = useMemo(
    () =>
      new Map<string, Id<"competitions">>(
        competitions.map((competition) => [
          String(competition.id),
          competition.id,
        ])
      ),
    [competitions]
  )
  const unsponsoredCompetitionsByPhase = useMemo(
    () => groupUnsponsoredCompetitionsByPhase(competitions),
    [competitions]
  )
  const sponsoredCompetitions = useMemo(
    () =>
      competitions
        .filter(
          (competition) => competition.sponsorPropertyStatus === "sponsor"
        )
        .sort((a, b) => a.compStart.localeCompare(b.compStart)),
    [competitions]
  )
  const createCompetitionId =
    subjectDraft.source === "hq_competition"
      ? subjectDraft.hqCompetitionId
      : subjectDraft.source === "custom"
        ? subjectDraft.customCompetitionId
        : null
  const selectedCompetition =
    createCompetitionId === null
      ? null
      : (competitionById.get(createCompetitionId) ?? null)
  const selectedWcaCompetitionId =
    subjectDraft.source === "wca_competition"
      ? subjectDraft.wca?.id
      : selectedCompetition?.wcaCompetitionId

  const previousClosedAuctionsForPanel = useMemo(() => {
    return filterPreviousClosedAuctionsForSubject(auctions, {
      competitionId: createCompetitionId,
      wcaCompetitionId: selectedWcaCompetitionId,
    })
  }, [auctions, createCompetitionId, selectedWcaCompetitionId])

  const existing =
    subjectDraft.source === "custom"
      ? undefined
      : findExistingAuction(
          auctions,
          createCompetitionId,
          selectedWcaCompetitionId
        )
  const subjectName =
    subjectDraft.source === "custom"
      ? subjectDraft.customName.trim()
      : subjectDraft.source === "wca_competition"
        ? subjectDraft.wca?.name
        : selectedCompetition?.name
  const needsWcaLink =
    subjectDraft.source === "hq_competition" &&
    selectedCompetition !== null &&
    !(selectedWcaCompetitionId ?? "").trim()

  const onCreateAuction = async (
    values: ValidatedAuctionForm,
    send: boolean
  ) => {
    const subject = buildAuctionSubjectInput(subjectDraft)
    if (!subject.ok) throw new Error(subject.error)
    const auctionId = await createAuction({
      subject: subject.value,
      framework: draft.framework,
      ...values,
    })
    if (send) {
      try {
        await launch(auctionId, values.startsAt)
        backToList()
        return
      } catch (error) {
        toast.error("Draft saved. Could not launch the auction.", {
          description: error instanceof Error ? error.message : undefined,
        })
        openEditAuction(auctionId)
        return
      }
    }
    toast.success("Draft saved.")
    backToList()
  }

  return (
    <Page.Shell
      title="New sponsorship auction"
      contentClassName={PAGE_CONTENT_PADDING_SCROLL}
    >
      <div className="mx-auto max-w-5xl space-y-4">
        <Button variant="ghost" size="sm" onClick={backToList}>
          <ArrowLeft />
          Back to auctions
        </Button>
        {loadingAuctions ||
        loadingCompetitions ||
        loadingSponsors ||
        !auctionDefaults ? (
          <SponsorInlineLoading />
        ) : (
          <AuctionSetupForm
            state="new"
            subjectName={subjectName ?? ""}
            draft={draft}
            onDraftChange={onDraftChange}
            activeSponsors={activeSponsors}
            onSave={onCreateAuction}
            blocked={!!existing}
            needsWcaLink={needsWcaLink}
          >
            <AuctionSubjectPicker
              draft={subjectDraft}
              onDraftChange={(patch) => {
                setSelection(applyAuctionSubjectDraftPatch(subjectDraft, patch))
              }}
              selectedCompetition={selectedCompetition}
              competitions={competitions}
              unsponsoredCompetitionsByPhase={unsponsoredCompetitionsByPhase}
              sponsoredCompetitions={sponsoredCompetitions}
              competitionIdByString={competitionIdByString}
              busyCompetitionId={busyCompetitionId}
              onRevertCompetitionSponsorOverride={
                onRevertCompetitionSponsorOverride
              }
              sponsorById={sponsorById}
            />
            {existing ? (
              <Alert>
                <AlertTitle>
                  This competition already has an auction.
                </AlertTitle>
                <AlertDescription>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      openEditAuction(existing.id)
                    }}
                  >
                    View existing auction
                  </Button>
                </AlertDescription>
              </Alert>
            ) : null}
          </AuctionSetupForm>
        )}
        <AuctionPanelHistory
          previousClosedAuctions={previousClosedAuctionsForPanel}
          sponsorById={sponsorById}
          onViewClosedAuction={viewClosedAuction}
        />
      </div>
    </Page.Shell>
  )
}
