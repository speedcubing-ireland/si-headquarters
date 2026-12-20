import { PropertyButton as TaskDateSelector } from "@/components/data-selectors/task-date-selector"
import { Link } from "@tanstack/react-router"
import { useMutation } from "convex/react"
import {
  AlertCircleIcon,
  ArrowUpRightIcon,
  CalendarIcon,
  CheckIcon,
  LayersIcon,
  Link2Icon,
  PackageCheckIcon,
  PlayIcon,
  SparklesIcon,
} from "lucide-react"
import { useState } from "react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item"
import { ResponsiveModal } from "@/components/ui/responsive-modal"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { unknownErrorMessage } from "@/convex/integrations/errorPayload"
import { formatDate, formatDateTime } from "@/lib/format/dates"
import { approvalLabel, type BatchAction, type CompleteRow } from "./board"
import { CertificateArtwork } from "./artwork"

interface Props {
  projectId: Id<"projects">
  row: CompleteRow
  editable: boolean
  onAction: (action: BatchAction) => void
  onExportPdf: () => void
  onLinkDesign: () => void
  close: () => void
  companions: string[]
}

export function CertificateDetails({
  projectId,
  row,
  editable,
  onAction,
  onExportPdf,
  onLinkDesign,
  close,
  companions,
}: Props) {
  const d = row.details
  const approve = useMutation(api.tasks.reviews.mutations.approveReviewer)
  const setStatus = useMutation(api.tasks.mutations.setTaskStatus)
  const share = useMutation(
    api.integrations.taskIntegrations.mutations.confirmManualStep
  )
  const setDueDate = useMutation(api.tasks.mutations.setTaskDueDate)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canva = d.canva

  function save(operation: () => Promise<null> | Promise<void>) {
    async function apply() {
      setPending(true)
      setError(null)
      try {
        await operation()
      } catch (caught) {
        setError(unknownErrorMessage(caught, { includeConvexError: true }))
      } finally {
        setPending(false)
      }
    }
    void apply()
  }

  const submit = d.submitStatus
  const submitted =
    d.designStatus === "awaiting-review" || d.designStatus === "done"
  const approvalText = approvalLabel(d)

  return (
    <ResponsiveModal.Root
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <ResponsiveModal.Content desktopClassName="sm:max-w-3xl">
        <ResponsiveModal.Header className="gap-1.5">
          <ResponsiveModal.Title className="leading-tight wrap-anywhere">
            {row.name}
          </ResponsiveModal.Title>
          <ResponsiveModal.Description className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <span className="inline-flex items-center gap-1 tabular-nums">
              <CalendarIcon className="size-3" />
              {row.start !== null ? formatDate(row.start) : "Date TBC"}
            </span>
            <span aria-hidden className="text-muted-foreground/40">
              ·
            </span>
            <Link
              className="inline-flex items-center gap-0.5 text-muted-foreground no-underline transition-colors hover:text-foreground hover:underline"
              to="/competitions/$id"
              params={{ id: row.competitionId }}
            >
              Competition
              <ArrowUpRightIcon className="size-3 opacity-70" />
            </Link>
            <span aria-hidden className="text-muted-foreground/40">
              ·
            </span>
            <Link
              className="inline-flex items-center gap-0.5 text-muted-foreground no-underline transition-colors hover:text-foreground hover:underline"
              to="/tasks/$id"
              params={{ id: row.flowId }}
            >
              Certificate flow
              <ArrowUpRightIcon className="size-3 opacity-70" />
            </Link>
          </ResponsiveModal.Description>
        </ResponsiveModal.Header>

        <ResponsiveModal.Body className="p-0">
          <div
            className={
              canva?.url != null ? "grid md:grid-cols-2 md:divide-x" : undefined
            }
          >
            {canva?.url != null ? (
              <div className="flex flex-col gap-4 p-4 sm:p-5">
                <CertificateArtwork
                  key={canva.designId}
                  projectId={projectId}
                  row={row}
                  editable={editable}
                  onExportPdf={onExportPdf}
                />
              </div>
            ) : null}
            <fieldset
              disabled={pending}
              className="grid min-w-0 content-start divide-y border-t disabled:opacity-70 md:border-t-0"
            >
              <section className="grid gap-2.5 p-4 sm:p-5">
                <Link
                  to="/tasks/$id"
                  params={{ id: d.designId }}
                  className="inline-flex w-fit items-center gap-1 text-sm font-semibold hover:underline"
                >
                  1. Design
                  <ArrowUpRightIcon className="size-3.5 text-muted-foreground" />
                </Link>
                {editable && (d.canGenerate || d.canLinkExisting) ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {d.canGenerate ? (
                      <Button
                        size="sm"
                        onClick={() => {
                          onAction("generate")
                        }}
                      >
                        <SparklesIcon />
                        {canva?.status === "error"
                          ? "Retry creating blank"
                          : "Create certificate blank"}
                      </Button>
                    ) : null}
                    {d.canLinkExisting ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={onLinkDesign}
                      >
                        <Link2Icon />
                        Link existing
                      </Button>
                    ) : null}
                  </div>
                ) : null}
                {canva?.status === "error" ? (
                  <Alert variant="destructive">
                    <AlertCircleIcon />
                    <AlertDescription>
                      {canva.message ??
                        "Canva couldn’t create the certificate blank."}
                    </AlertDescription>
                  </Alert>
                ) : null}
                {canva?.status === "running" ? (
                  <p role="status" className="text-xs text-muted-foreground">
                    Creating a certificate blank in Canva…
                  </p>
                ) : null}
                {canva?.status === "awaiting_manual_share" ? (
                  <p className="text-xs text-muted-foreground">
                    Share the design with the team in Canva, then confirm below.
                  </p>
                ) : null}
                {d.paused ? (
                  <p className="text-xs text-muted-foreground">
                    Start design work to submit the certificate for approval.
                  </p>
                ) : d.designStatus === "cancelled" ? (
                  <p className="text-xs text-muted-foreground">
                    Design cancelled.
                  </p>
                ) : null}
                {editable ? (
                  <div className="flex flex-wrap gap-2">
                    {canva?.status === "awaiting_manual_share" ? (
                      <Button
                        size="sm"
                        onClick={() => {
                          save(() =>
                            share({
                              id: canva.id,
                              expectedStatus: "awaiting_manual_share",
                              completedMessage: "Manual step confirmed.",
                            })
                          )
                        }}
                      >
                        <CheckIcon />
                        Confirm shared
                      </Button>
                    ) : null}
                    {d.paused ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          save(() =>
                            setStatus({ id: row.flowId, status: "auto" })
                          )
                        }}
                      >
                        <PlayIcon />
                        Start design work
                      </Button>
                    ) : null}
                    {!submitted &&
                    submit &&
                    canva?.status !== "awaiting_manual_share" &&
                    canva?.status !== "running" ? (
                      <Button
                        size="sm"
                        variant={canva?.url != null ? "default" : "outline"}
                        onClick={() => {
                          save(() =>
                            setStatus({ id: d.designId, status: submit })
                          )
                        }}
                      >
                        {submit === "done"
                          ? "Mark design done"
                          : "Request review"}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </section>

              <section className="grid gap-2.5 p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">2. Approval</h3>
                  <Badge variant="outline">{approvalText}</Badge>
                </div>
                {d.reviewers.length > 0 ? (
                  <ItemGroup className="gap-2">
                    {d.reviewers.map((r) => (
                      <Item key={r._id} variant="muted" size="xs">
                        <ItemContent>
                          <ItemTitle className="text-xs">
                            {r.name ?? "Reviewer"}
                          </ItemTitle>
                        </ItemContent>
                        <ItemActions>
                          {r.approved ? (
                            <Badge variant="outline">
                              <CheckIcon />
                              Approved
                            </Badge>
                          ) : editable &&
                            d.designStatus === "awaiting-review" ? (
                            <Button
                              size="xs"
                              onClick={() => {
                                save(() =>
                                  approve({
                                    taskId: d.designId,
                                    reviewer: r.reviewer,
                                  })
                                )
                              }}
                            >
                              Approve
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              {d.designStatus === "awaiting-review"
                                ? "Pending"
                                : "Needs submission"}
                            </span>
                          )}
                        </ItemActions>
                      </Item>
                    ))}
                  </ItemGroup>
                ) : null}
              </section>

              <section className="grid gap-3 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link
                    to="/tasks/$id"
                    params={{ id: d.orderId }}
                    className="inline-flex w-fit items-center gap-1 text-sm font-semibold hover:underline"
                  >
                    3. Print order
                    <ArrowUpRightIcon className="size-3.5 text-muted-foreground" />
                  </Link>
                  {d.batch ? (
                    <Button variant="ghost" size="xs" asChild>
                      <Link to="/tasks/$id" params={{ id: d.batch.id }}>
                        Batch task
                        <ArrowUpRightIcon />
                      </Link>
                    </Button>
                  ) : null}
                </div>

                {d.orderRecorded ? (
                  <Alert>
                    <PackageCheckIcon />
                    <AlertTitle>
                      Order recorded
                      {d.purchase ? ` · ${d.purchase.supplier}` : ""}
                    </AlertTitle>
                    {d.purchase || companions.length > 0 ? (
                      <AlertDescription className="grid gap-0.5 text-xs">
                        {d.purchase?.reference != null ? (
                          <span>Reference {d.purchase.reference}</span>
                        ) : null}
                        {d.purchase ? (
                          <span>{formatDateTime(d.purchase.recorded.at)}</span>
                        ) : null}
                        {companions.length ? (
                          <span>Ordered with {companions.join(", ")}</span>
                        ) : null}
                      </AlertDescription>
                    ) : null}
                  </Alert>
                ) : d.orderStatus === "done" ? (
                  <Alert>
                    <AlertCircleIcon />
                    <AlertDescription>
                      Task complete, no order recorded
                    </AlertDescription>
                  </Alert>
                ) : d.orderStatus === "cancelled" ? (
                  <p className="text-xs text-muted-foreground">
                    Order cancelled
                  </p>
                ) : (
                  <>
                    {editable ? (
                      <Field orientation="horizontal">
                        <FieldLabel htmlFor="cert-order-due">
                          Order by
                        </FieldLabel>
                        <TaskDateSelector
                          id="cert-order-due"
                          value={d.dueDate}
                          onChange={(dueDate) => {
                            save(() => setDueDate({ id: d.orderId, dueDate }))
                          }}
                        />
                      </Field>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        {d.dueDate !== null
                          ? `Order by ${formatDate(d.dueDate)}`
                          : "No deadline set"}
                      </p>
                    )}

                    {d.previousPurchase != null ? (
                      <p className="text-sm text-muted-foreground">
                        Previous order: {d.previousPurchase.supplier}
                        {d.previousPurchase.reference !== null
                          ? ` · ${d.previousPurchase.reference}`
                          : ""}
                        {" · "}
                        {formatDateTime(d.previousPurchase.recorded.at)}
                      </p>
                    ) : null}

                    {d.otherProject ? (
                      <p className="text-xs text-muted-foreground">
                        This order is planned in another project.
                      </p>
                    ) : !d.canOrder ? (
                      <p className="text-xs text-muted-foreground">
                        Finish design and approval before recording a purchase.
                      </p>
                    ) : null}

                    {editable && (d.canPlan || d.canOrder) ? (
                      <div className="flex flex-wrap gap-2 pt-0.5">
                        {d.canOrder ? (
                          <Button
                            size="sm"
                            onClick={() => {
                              onAction("order")
                            }}
                          >
                            <PackageCheckIcon />
                            {d.batch ? "Record this order" : "Record order"}
                          </Button>
                        ) : null}
                        {d.canPlan ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              onAction("plan")
                            }}
                          >
                            <LayersIcon />
                            Create print batch
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </>
                )}
              </section>
            </fieldset>
          </div>

          {error !== null ? (
            <div className="border-t p-4">
              <Alert variant="destructive">
                <AlertCircleIcon />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            </div>
          ) : null}
        </ResponsiveModal.Body>
      </ResponsiveModal.Content>
    </ResponsiveModal.Root>
  )
}
