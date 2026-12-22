import { ArrowLeft } from "lucide-react"
import { useMemo } from "react"
import { toast } from "sonner"
import { Page, PAGE_CONTENT_PADDING_SCROLL } from "@/components/layout/page"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  sponsorshipStateBadgeVariant,
  sponsorshipStateLabel,
} from "../../lib/sponsorship-ui"
import { AuctionSetupForm } from "../components/auction-setup-form"
import { CompetitionOverrideAlert } from "../components/competition-override-alert"
import { SponsorInlineLoading } from "@/plugins/sponsor/components/sponsor-ui"
import { AbilityRouteGuard } from "@/features/auth"
import type { Id } from "@/convex/_generated/dataModel"
import {
  AuctionEndAction,
  AuctionSubjectDetails,
  AuctionParticipation,
} from "@/plugins/sponsor/admin/components/auction-edit-panel"
import { AuctionPanelHistory } from "@/plugins/sponsor/admin/components/auction-panel-history"
import type { ValidatedAuctionForm } from "@/plugins/sponsor/admin/auction-editor-draft"
import {
  attachSponsorNames,
  filterPreviousClosedAuctionsForSubject,
} from "@/plugins/sponsor/admin/sponsorship-admin-derivations"
import { useAuctionEditorDraft } from "@/plugins/sponsor/admin/hooks/use-auction-editor-draft"
import { useAuctionLifecycleActions } from "@/plugins/sponsor/admin/hooks/use-auction-lifecycle-actions"
import { useCompetitionOverrideRevert } from "@/plugins/sponsor/admin/hooks/use-competition-override-revert"
import { useSponsorshipEditorNavigation } from "@/plugins/sponsor/admin/use-sponsorship-admin-search"
import {
  useSponsors,
  useSponsorshipAuctionManagerView,
  useSponsorshipAuctionMutations,
  useSponsorshipAuctionsForManager,
  useSponsorshipCompetitionsForManager,
} from "@/plugins/sponsor/hooks/use-sponsorship"

export function AuctionEditRoute({
  auctionId,
}: {
  auctionId: Id<"sponsorshipAuctions">
}) {
  return (
    <AbilityRouteGuard
      action="access"
      subject="SponsorPortalAdmin"
      deniedMessage="Directors or Finance Team access is required."
      loadingMessage="Loading sponsorship admin…"
    >
      <AuctionEditContent auctionId={auctionId} />
    </AbilityRouteGuard>
  )
}

function AuctionEditContent({
  auctionId,
}: {
  auctionId: Id<"sponsorshipAuctions">
}) {
  const { backToList, viewClosedAuction } = useSponsorshipEditorNavigation()
  const { auctions, isLoading: isLoadingAuctions } =
    useSponsorshipAuctionsForManager()
  const { competitions } = useSponsorshipCompetitionsForManager()
  const { sponsors, isLoading: loadingSponsors } = useSponsors()
  const { managerView, isLoading: isLoadingManagerView } =
    useSponsorshipAuctionManagerView(auctionId)
  const { updateAuction } = useSponsorshipAuctionMutations()
  const { draft, dirty, updateDraft } = useAuctionEditorDraft(managerView)
  const lifecycle = useAuctionLifecycleActions()
  const { busyCompetitionId, onRevertCompetitionSponsorOverride } =
    useCompetitionOverrideRevert()

  const activeSponsors = useMemo(
    () => sponsors.filter((sponsor) => sponsor.active),
    [sponsors]
  )
  const sponsorById = useMemo(
    () => new Map(sponsors.map((sponsor) => [sponsor.id, sponsor])),
    [sponsors]
  )
  const resolveSponsorName = (sponsorId: Id<"sponsors">): string =>
    sponsorById.get(sponsorId)?.name ?? "Unknown sponsor"
  const competitionById = useMemo(
    () =>
      new Map(competitions.map((competition) => [competition.id, competition])),
    [competitions]
  )

  const selectedAuction = auctions.find((auction) => auction.id === auctionId)
  const selectedCompetitionId =
    selectedAuction?.associatedCompetitionId ?? selectedAuction?.competitionId
  const panelCompetition =
    selectedCompetitionId !== undefined
      ? (competitionById.get(selectedCompetitionId) ?? null)
      : null
  const selectedWcaCompetitionId =
    selectedAuction?.wcaCompetitionId ?? panelCompetition?.wcaCompetitionId
  const previousClosedAuctionsForPanel = useMemo(() => {
    if (selectedAuction === undefined) {
      return []
    }
    return filterPreviousClosedAuctionsForSubject(auctions, {
      selectedAuctionId: selectedAuction.id,
      competitionId: selectedCompetitionId,
      wcaCompetitionId: selectedWcaCompetitionId,
    })
  }, [
    auctions,
    selectedAuction,
    selectedCompetitionId,
    selectedWcaCompetitionId,
  ])

  if (isLoadingManagerView || isLoadingAuctions || loadingSponsors) {
    return (
      <Page.Shell title="Sponsorship auction">
        <SponsorInlineLoading className="py-10" />
      </Page.Shell>
    )
  }

  if (managerView === null || selectedAuction === undefined || draft === null) {
    return (
      <Page.Shell
        title="Sponsorship auction"
        contentClassName={PAGE_CONTENT_PADDING_SCROLL}
      >
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={backToList}
        >
          <ArrowLeft className="size-4" />
          Back to auctions
        </Button>
        <p className="text-sm text-muted-foreground">
          This auction no longer exists.
        </p>
      </Page.Shell>
    )
  }

  const { auction } = managerView
  const editable = auction.state === "draft" || auction.state === "scheduled"
  const onSave = async (values: ValidatedAuctionForm, send: boolean) => {
    if (dirty) {
      await updateAuction({
        auctionId,
        framework: draft.framework,
        ...values,
        startsAt:
          values.startsAt === auction.startsAt ? undefined : values.startsAt,
        endsAt: values.endsAt === auction.endsAt ? undefined : values.endsAt,
        ...(draft.isCustomOffering
          ? {
              offeringName: draft.customOfferingName,
              offeringDescriptionMarkdown:
                draft.customOfferingDescriptionMarkdown,
            }
          : {}),
      })
    }
    if (send) await lifecycle.launch(auctionId, values.startsAt)
    else
      toast.success(
        auction.state === "scheduled" ? "Schedule updated." : "Draft saved."
      )
    backToList()
  }
  const onEnd = async () => {
    if (auction.state === "active") {
      if (await lifecycle.close(auctionId)) viewClosedAuction(auctionId)
    } else if (await lifecycle.remove(auctionId)) backToList()
  }
  const details = (
    <AuctionSubjectDetails
      view={managerView}
      draft={draft}
      onDraftChange={updateDraft}
      busy={lifecycle.busy}
      onRefresh={() => void lifecycle.refresh(auctionId)}
    />
  )
  return (
    <Page.Shell
      title="Sponsorship auction"
      contentClassName={PAGE_CONTENT_PADDING_SCROLL}
    >
      <div
        className={
          editable
            ? "mx-auto max-w-5xl space-y-4"
            : "mx-auto max-w-2xl space-y-4"
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={
              auction.state === "closed"
                ? () => {
                    viewClosedAuction(auctionId)
                  }
                : backToList
            }
          >
            <ArrowLeft />
            Back to {auction.state === "closed" ? "results" : "auctions"}
          </Button>
          <Badge variant={sponsorshipStateBadgeVariant(auction.state)}>
            {sponsorshipStateLabel(auction.state)}
          </Badge>
        </div>
        {panelCompetition ? (
          <CompetitionOverrideAlert
            competition={panelCompetition}
            manualSponsorName={
              panelCompetition.manualSponsorId !== undefined
                ? sponsorById.get(panelCompetition.manualSponsorId)?.name
                : undefined
            }
            busy={busyCompetitionId === panelCompetition.id}
            onRevert={(id) => void onRevertCompetitionSponsorOverride(id)}
          />
        ) : null}
        {auction.state === "draft" || auction.state === "scheduled" ? (
          <AuctionSetupForm
            state={auction.state}
            originalSchedule={auction}
            draft={draft}
            onDraftChange={updateDraft}
            activeSponsors={activeSponsors}
            dirty={dirty}
            onSave={onSave}
            needsWcaLink={
              auction.subject.kind !== "custom" &&
              !(managerView.competitionWcaCompetitionId ?? "").trim()
            }
            subjectName={
              draft.isCustomOffering
                ? draft.customOfferingName
                : auction.subjectName
            }
          >
            {details}
          </AuctionSetupForm>
        ) : (
          <>
            <AuctionParticipation
              view={managerView}
              outcomes={attachSponsorNames(
                managerView.sponsorOutcomes,
                resolveSponsorName
              )}
            />
            {details}
          </>
        )}
        <AuctionPanelHistory
          previousClosedAuctions={previousClosedAuctionsForPanel}
          sponsorById={sponsorById}
          onViewClosedAuction={viewClosedAuction}
        />
        <AuctionEndAction
          view={managerView}
          busy={lifecycle.busy}
          onConfirm={() => void onEnd()}
        />
      </div>
    </Page.Shell>
  )
}
