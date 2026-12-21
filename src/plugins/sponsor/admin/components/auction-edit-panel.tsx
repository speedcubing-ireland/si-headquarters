import { RefreshCw } from "lucide-react"
import { Streamdown } from "streamdown"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Field, FieldLabel, FieldDescription } from "@/components/ui/field"
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card"
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogHeader,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog"
import {
  Accordion,
  AccordionTrigger,
  AccordionItem,
  AccordionContent,
} from "@/components/ui/accordion"
import { MarkdownEditorField } from "@/features/shared/markdown-editor-field"
import { formatDateRange, formatDateTime } from "@/lib/format/dates"
import {
  auctionFrameworkLabel,
  isProxyAuctionFramework,
} from "@/convex/plugins/sponsor/lib/types"
import { formatCurrencyFromCents } from "../../lib/sponsorship-ui"
import type { ManagerView } from "../manager-types"
import type { AuctionEditorDraft } from "../auction-editor-draft"
import type { SponsorBidOutcomeDisplay } from "../types"
import { AuctionBidStatusSection } from "./auction-bid-status-section"

export function AuctionSubjectDetails({
  view,
  draft,
  onDraftChange,
  onRefresh,
  busy,
}: {
  view: ManagerView
  draft: AuctionEditorDraft
  onDraftChange: (patch: Partial<AuctionEditorDraft>) => void
  onRefresh: () => void
  busy: boolean
}) {
  const {
    auction,
    competitionSummary: summary,
    competitionSummarySource: source,
    competitionSummaryFetchedAt: fetchedAt,
  } = view
  const editing = auction.state === "draft" || auction.state === "scheduled"
  if (auction.subject.kind === "custom") {
    if (!editing)
      return auction.subject.descriptionMarkdown ? (
        <Accordion type="single" collapsible>
          <AccordionItem value="offering">
            <AccordionTrigger>Offering details</AccordionTrigger>
            <AccordionContent>
              <Streamdown>{auction.subject.descriptionMarkdown}</Streamdown>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      ) : null
    return (
      <>
        <Field>
          <FieldLabel htmlFor="offering-name">Offering name</FieldLabel>
          <Input
            id="offering-name"
            value={draft.customOfferingName}
            onChange={(event) => {
              onDraftChange({ customOfferingName: event.target.value })
            }}
            required
          />
        </Field>
        <MarkdownEditorField
          id="custom-offering-description"
          label="Offering description"
          placeholder="Describe what the sponsor receives…"
          value={draft.customOfferingDescriptionMarkdown}
          onChange={(value) => {
            onDraftChange({ customOfferingDescriptionMarkdown: value })
          }}
        />
      </>
    )
  }
  return (
    <div className="space-y-2">
      {editing ? (
        <h2 className="font-heading text-lg font-semibold">
          {auction.subjectName}
        </h2>
      ) : null}
      <FieldDescription>
        {formatDateRange(summary.startDate, summary.endDate)}
        {summary.competitorLimit !== undefined
          ? ` · ${String(summary.competitorLimit)} competitors`
          : null}
      </FieldDescription>
      {!(view.competitionWcaCompetitionId ?? "").trim() ? (
        <FieldDescription>
          Link this competition to WCA before scheduling.
        </FieldDescription>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <FieldDescription>
            {source === "wca" && fetchedAt !== undefined
              ? `Synced ${formatDateTime(fetchedAt)}`
              : "WCA details pending"}
          </FieldDescription>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={onRefresh}
          >
            <RefreshCw />
            Refresh
          </Button>
        </div>
      )}
    </div>
  )
}

export function AuctionParticipation({
  view,
  outcomes,
}: {
  view: ManagerView
  outcomes: SponsorBidOutcomeDisplay[]
}) {
  const { auction } = view
  const closed = auction.state === "closed"
  const price = closed
    ? auction.settlementAmountCents
    : isProxyAuctionFramework(auction.framework)
      ? auction.currentPriceCents
      : undefined
  return (
    <Card>
      <CardHeader>
        <CardTitle>{auction.subjectName}</CardTitle>
        <CardDescription>
          {auctionFrameworkLabel(auction.framework)} ·{" "}
          {closed ? "Ended" : "Ends"} {formatDateTime(auction.endsAt)}
        </CardDescription>
        <CardDescription>
          Minimum{" "}
          {formatCurrencyFromCents(auction.startPriceCents, auction.currency)}
          {price !== undefined
            ? ` · ${closed ? "Final" : "Current"} price ${formatCurrencyFromCents(price, auction.currency)}`
            : closed
              ? " · No winner"
              : null}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <AuctionBidStatusSection closed={closed} outcomes={outcomes} />
      </CardContent>
    </Card>
  )
}

export function AuctionEndAction({
  view,
  busy,
  onConfirm,
}: {
  view: ManagerView
  busy: boolean
  onConfirm: () => void
}) {
  const { state, subjectName } = view.auction
  if (state === "closed") return null
  const label =
    state === "active"
      ? "End bidding now"
      : state === "scheduled"
        ? "Cancel scheduled auction"
        : "Delete draft"
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          disabled={busy}
          variant="ghost"
          size="sm"
          className="text-destructive"
        >
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{label}?</AlertDialogTitle>
          <AlertDialogDescription>
            {state === "active"
              ? `Bidding for ${subjectName} will stop immediately. The result will be final and sponsors will be notified.`
              : state === "scheduled"
                ? `This deletes the scheduled auction for ${subjectName}. Sponsors who received invitations won’t be emailed about the cancellation.`
                : `The draft for ${subjectName} will be permanently deleted.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Go back</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            {label}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
