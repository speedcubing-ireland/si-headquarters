import { Link } from "@tanstack/react-router"
import { useMutation, useQuery } from "convex/react"
import { useState, type ReactNode } from "react"
import { toast } from "sonner"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item"
import { ResponsiveModal } from "@/components/ui/responsive-modal"
import { Spinner } from "@/components/ui/spinner"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import type { ProjectPageData } from "@/features/shared/page-data"
import { getTaskStatusLabel } from "@/features/tasks/status/meta"
import { TaskStatusIcon } from "@/features/tasks/status/task-status-icon"
import { formatDate } from "@/lib/format/dates"
import { unknownErrorMessage } from "@/convex/integrations/errorPayload"
import {
  hasCanvaDesign,
  hasSteps,
  orderLabel,
  type CompleteRow,
  type Row,
  type SelectionAction,
} from "./board"

export function PlannedBatches({
  rows,
  open,
}: {
  rows: Row[]
  open: (id: Id<"tasks">) => void
}) {
  const plans = new Map(
    rows.flatMap((row) => {
      const batch = row.details?.batch
      return batch ? [[batch.id, batch.name] as const] : []
    })
  )
  if (!plans.size) return null
  return (
    <section aria-label="Print batches" className="grid gap-2">
      <h3 className="text-sm font-semibold">Print batches</h3>
      <ItemGroup className="gap-1" aria-label="Active print batches">
        {[...plans].map(([id, name]) => (
          <Item role="listitem" key={id} size="sm" variant="outline">
            <ItemContent>
              <ItemTitle>{name}</ItemTitle>
            </ItemContent>
            <ItemActions>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  open(id)
                }}
              >
                Open batch
              </Button>
            </ItemActions>
          </Item>
        ))}
      </ItemGroup>
    </section>
  )
}

function CancelPrintBatch({ id }: { id: Id<"tasks"> }) {
  const updateStatus = useMutation(api.tasks.mutations.setTaskStatus)
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function cancel() {
    setPending(true)
    setError(null)
    try {
      await updateStatus({ id, status: "cancelled" })
      setOpen(false)
      toast.success("Print batch cancelled")
    } catch (caught) {
      setError(unknownErrorMessage(caught, { includeConvexError: true }))
    } finally {
      setPending(false)
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) {
          setOpen(next)
          setError(null)
        }
      }}
    >
      <AlertDialogTrigger asChild>
        <Button type="button" variant="ghost" size="sm">
          Cancel batch
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Cancel this print batch?</AlertDialogTitle>
          <AlertDialogDescription>
            This cancels the project task and releases competitions that haven’t
            been ordered. Recorded orders stay in place.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error !== null ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Keep batch</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={() => {
              void cancel()
            }}
          >
            {pending ? <Spinner /> : null}
            Cancel batch
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function BatchDetails({
  project,
  batchTaskId,
  dialogOpen,
  close,
  openCompetition,
  run,
  children,
}: {
  project: ProjectPageData
  batchTaskId: Id<"tasks">
  dialogOpen: boolean
  close: () => void
  openCompetition: (id: Id<"tasks">) => void
  run: (action: SelectionAction, rows: CompleteRow[]) => void
  children: (rows: CompleteRow[]) => ReactNode
}) {
  const batch = useQuery(api.plugins.certificates.queries.getBatch, {
    projectId: project._id,
    batchTaskId,
  })
  const members = batch?.members.filter(hasSteps) ?? []
  if (dialogOpen) return children(members)
  const openBatch = batch?.active === true
  const eligible = members.filter(
    (row) =>
      row.inactiveReason === null && row.details.canEdit && row.details.canOrder
  )
  const pdfs = (batch?.members ?? [])
    .filter((row) => row.inactiveReason === null)
    .filter(hasCanvaDesign)
    .filter((row) => row.details.canEdit)
  const actionableCount = members.filter(
    (row) =>
      row.inactiveReason === null &&
      row.details.orderStatus !== "done" &&
      row.details.orderStatus !== "cancelled"
  ).length
  const canRecordAll =
    batch?.completeMembership === true && eligible.length === actionableCount

  return (
    <ResponsiveModal.Root
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <ResponsiveModal.Content desktopClassName="sm:max-w-xl">
        <ResponsiveModal.Header>
          <ResponsiveModal.Title>
            {batch?.name ?? "Print batch"}
          </ResponsiveModal.Title>
          {batch ? (
            <ResponsiveModal.Description>
              {project.name}
              {batch.dueDate !== null
                ? ` · Due ${formatDate(batch.dueDate)}`
                : ""}
            </ResponsiveModal.Description>
          ) : null}
        </ResponsiveModal.Header>
        <ResponsiveModal.Body className="grid gap-4">
          {batch === undefined ? (
            <p
              className="flex items-center gap-2 text-sm text-muted-foreground"
              role="status"
            >
              <Spinner />
              Loading batch…
            </p>
          ) : batch === null ? (
            <p className="text-sm text-muted-foreground">
              This print batch is no longer available.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm">
                  <TaskStatusIcon status={batch.status} aria-hidden />
                  {getTaskStatusLabel(batch.status)}
                </span>
                <div className="flex flex-wrap gap-2">
                  <Button asChild size="sm" variant="outline">
                    <Link to="/tasks/$id" params={{ id: batch.id }}>
                      Open project task
                    </Link>
                  </Button>
                  {batch.canCancel ? <CancelPrintBatch id={batch.id} /> : null}
                </div>
              </div>
              {batch.members.length ? (
                <ItemGroup
                  aria-label="Competitions in this print batch"
                  className="gap-1"
                >
                  {batch.members.map((row) => (
                    <Item
                      key={row.flowId}
                      role="listitem"
                      size="sm"
                      variant="outline"
                    >
                      <ItemContent>
                        <ItemTitle>{row.name}</ItemTitle>
                        <ItemDescription>
                          {row.inactiveReason ??
                            (row.details
                              ? orderLabel(row.details)
                              : "Certificate steps missing")}
                          {row.details?.dueDate != null
                            ? ` · Order by ${formatDate(row.details.dueDate)}`
                            : ""}
                        </ItemDescription>
                      </ItemContent>
                      {row.details && row.inactiveReason === null ? (
                        <ItemActions>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              openCompetition(row.flowId)
                            }}
                          >
                            Details
                          </Button>
                        </ItemActions>
                      ) : null}
                    </Item>
                  ))}
                </ItemGroup>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No competitions to show.
                </p>
              )}
              {project.canUpdate &&
              openBatch &&
              actionableCount > 0 &&
              eligible.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No competition is ready to record an order. Open Details to
                  check designs and approvals.
                </p>
              ) : null}
            </>
          )}
        </ResponsiveModal.Body>
        <ResponsiveModal.Footer>
          <ResponsiveModal.Close asChild>
            <Button type="button" variant="outline">
              Close
            </Button>
          </ResponsiveModal.Close>
          {project.canUpdate && pdfs.length ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                run("pdf", pdfs)
              }}
            >
              Download{" "}
              {pdfs.length === 1 ? "PDF" : `${String(pdfs.length)} PDFs`}
            </Button>
          ) : null}
          {project.canUpdate && openBatch && eligible.length ? (
            <Button
              type="button"
              onClick={() => {
                run("order", eligible)
              }}
            >
              {canRecordAll
                ? "Record order"
                : `Record order for ${String(eligible.length)} ready`}
            </Button>
          ) : null}
        </ResponsiveModal.Footer>
      </ResponsiveModal.Content>
    </ResponsiveModal.Root>
  )
}

export function TaskWorkbenchLink({
  projectId,
  taskId,
}: {
  projectId: Id<"projects">
  taskId: Id<"tasks">
}) {
  const batch = useQuery(api.plugins.certificates.queries.getBatch, {
    projectId,
    batchTaskId: taskId,
  })
  if (!batch) return null
  return (
    <Button asChild size="sm" variant="outline">
      <Link
        to="/projects/$id"
        params={{ id: projectId }}
        search={{ workbenchTask: taskId }}
      >
        Open print batch
      </Link>
    </Button>
  )
}
