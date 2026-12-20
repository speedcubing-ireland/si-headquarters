import { BatchMembers } from "./certificate-item"
import { Link } from "@tanstack/react-router"
import { useMutation, useQuery } from "convex/react"
import { useEffect, useRef, useState } from "react"
import { ArrowUpRightIcon, PrinterIcon } from "lucide-react"
import { groupBy } from "@/convex/utils"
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
  ItemTitle,
} from "@/components/ui/item"
import { Spinner } from "@/components/ui/spinner"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import type { ProjectPageData } from "@/features/shared/page-data"
import { formatDate } from "@/lib/format/dates"
import { unknownErrorMessage } from "@/convex/integrations/errorPayload"
import {
  hasCanvaDesign,
  hasSteps,
  type CompleteRow,
  type Row,
  type SelectionAction,
} from "./board"

interface BatchProps {
  project: Pick<ProjectPageData, "_id" | "canUpdate">
  focusedId: Id<"tasks"> | null
  openCompetition: (id: Id<"tasks">) => void
  run: (action: SelectionAction, rows: CompleteRow[]) => void
}

export function PlannedBatches({
  rows,
  ...props
}: BatchProps & { rows: Row[] }) {
  const groups = groupBy(
    rows.filter(hasSteps).filter((row) => row.details.batch !== null),
    (row) => row.details.batch?.id
  )
  return [...groups.values()].map((members) => {
    const batch = members[0].details.batch
    return batch ? (
      <PrintBatch key={batch.id} batch={batch} members={members} {...props} />
    ) : null
  })
}

function PrintBatch({
  project,
  focusedId,
  openCompetition,
  run,
  batch,
  members,
}: BatchProps & {
  batch: NonNullable<CompleteRow["details"]["batch"]>
  members: CompleteRow[]
}) {
  const section = useRef<HTMLElement>(null)
  useEffect(() => {
    if (focusedId === batch.id)
      section.current?.scrollIntoView({ block: "nearest" })
  }, [focusedId, batch.id])

  const outstanding = members.filter(
    (row) =>
      row.details.orderStatus !== "done" &&
      row.details.orderStatus !== "cancelled"
  )
  const editable = outstanding.filter(
    (row) => project.canUpdate && row.details.canEdit
  )
  const blanks = editable.filter((row) => row.details.canGenerate)
  const ready = editable.filter((row) => row.details.canOrder)
  const pdfs = ready.filter(hasCanvaDesign)
  return (
    <section
      ref={section}
      aria-label={batch.name}
      className="grid min-w-0 gap-3 border-b pb-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="min-w-0 text-sm font-semibold">
          <Link
            className="inline-flex items-center gap-1 hover:underline"
            to="/tasks/$id"
            params={{ id: batch.id }}
          >
            <PrinterIcon className="size-4 shrink-0 text-muted-foreground" />
            <span className="wrap-anywhere">{batch.name}</span>
            <ArrowUpRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
          </Link>
        </h3>
        {batch.dueDate !== null ? (
          <span className="text-xs text-muted-foreground">
            Due {formatDate(batch.dueDate)}
          </span>
        ) : null}
      </div>
      <BatchMembers rows={members} openCompetition={openCompetition} />
      {project.canUpdate && outstanding.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          {blanks.length ? (
            <Button
              size="sm"
              onClick={() => {
                run("generate", blanks)
              }}
            >
              {blanks.length === 1
                ? "Create certificate blank"
                : `Create ${String(blanks.length)} certificate blanks`}
            </Button>
          ) : null}
          {pdfs.length ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                run("pdf", pdfs)
              }}
            >
              {pdfs.length === 1
                ? "Download PDF"
                : `Download ${String(pdfs.length)} PDFs`}
            </Button>
          ) : null}
          {ready.length ? (
            <Button
              size="sm"
              onClick={() => {
                run("order", ready)
              }}
            >
              Record order ({ready.length})
            </Button>
          ) : null}
          <CancelPrintBatch id={batch.id} projectId={project._id} />
        </div>
      ) : null}
    </section>
  )
}

function CancelPrintBatch({
  id,
  projectId,
}: {
  id: Id<"tasks">
  projectId: Id<"projects">
}) {
  const updateStatus = useMutation(api.tasks.mutations.setTaskStatus)
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const batch = useQuery(
    api.plugins.certificates.queries.getBatch,
    open ? { projectId, batchTaskId: id } : "skip"
  )

  async function cancel() {
    if (batch?.canCancel !== true) return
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
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="ml-auto text-muted-foreground"
        >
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
        {batch !== undefined && batch?.canCancel !== true ? (
          <p role="alert" className="text-sm">
            This task can’t be cancelled in its current state.
          </p>
        ) : null}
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
            disabled={pending || batch?.canCancel !== true}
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
    <Item variant="muted" size="sm">
      <ItemContent>
        <ItemTitle>
          {batch.completeMembership ? "Print batch" : "Visible competitions"}
        </ItemTitle>
        <ItemDescription>
          {batch.members.map((row) => row.name).join(", ")}
        </ItemDescription>
      </ItemContent>
      {batch.active ? (
        <ItemActions>
          <Button asChild size="sm" variant="outline">
            <Link
              to="/projects/$id"
              params={{ id: projectId }}
              search={{ workbenchTask: taskId }}
            >
              View on workbench
            </Link>
          </Button>
        </ItemActions>
      ) : null}
    </Item>
  )
}
