import { BatchMembers } from "./certificate-item"
import { Link } from "@tanstack/react-router"
import { useMutation, useQuery } from "convex/react"
import type { FunctionReturnType } from "convex/server"
import { useEffect, useRef, useState } from "react"
import { ArrowUpRightIcon, CircleAlertIcon, PrinterIcon } from "lucide-react"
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
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import { EditBatch } from "./edit-batch"
import { Spinner } from "@/components/ui/spinner"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import type { ProjectPageData } from "@/features/shared/page-data"
import { isTerminalComplete } from "@/convex/tasks/status/rules"
import { formatDate } from "@/lib/format/dates"
import { unknownErrorMessage } from "@/convex/integrations/errorPayload"
import {
  byDeadline,
  hasCanvaDesign,
  hasSteps,
  type CompleteRow,
  type Row,
  type SelectionAction,
} from "./board"

type BatchData = NonNullable<
  FunctionReturnType<typeof api.plugins.certificates.queries.getBatch>
>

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
  const available = rows
    .filter(hasSteps)
    .filter((row) => row.details.canPlan && row.details.canEdit)
    .sort(byDeadline)
  const groups = groupBy(
    rows.filter(hasSteps).filter((row) => row.details.batch !== null),
    (row) => row.details.batch?.id
  )
  return [...groups.values()].map((members) => {
    const batch = members[0].details.batch
    return batch ? (
      <PrintBatch
        key={batch.id}
        batch={batch}
        members={members}
        available={available}
        {...props}
      />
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
  available,
}: BatchProps & {
  batch: NonNullable<CompleteRow["details"]["batch"]>
  members: CompleteRow[]
  available: CompleteRow[]
}) {
  const [editing, setEditing] = useState(false)
  const section = useRef<HTMLElement>(null)
  useEffect(() => {
    if (focusedId === batch.id)
      section.current?.scrollIntoView({ block: "nearest" })
  }, [focusedId, batch.id])

  const data = useQuery(
    api.plugins.certificates.queries.getBatch,
    project.canUpdate
      ? { projectId: project._id, batchTaskId: batch.id }
      : "skip"
  )
  let completion = data === null ? null : data?.completion
  if (completion?.ready === true && data) {
    const visibleOrders = new Set(members.map(({ details }) => details.orderId))
    const currentOrders = data.members.filter(
      (row) => row.inactiveReason === null
    )
    if (
      currentOrders.length !== visibleOrders.size ||
      currentOrders.some(
        (row) => !row.details || !visibleOrders.has(row.details.orderId)
      )
    )
      completion = undefined
  }
  const blanks = members.filter(
    ({ details }) =>
      details.canEdit &&
      details.canGenerate &&
      !isTerminalComplete(details.orderStatus)
  )
  const pdfs = members
    .filter(hasCanvaDesign)
    .filter((row) => row.details.canEdit)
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
        <div className="flex items-center gap-2">
          {batch.dueDate !== null ? (
            <span className="text-xs text-muted-foreground">
              Due {formatDate(batch.dueDate)}
            </span>
          ) : null}
          {project.canUpdate && members.every((row) => row.details.canEdit) ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setEditing(true)
              }}
            >
              Edit batch
            </Button>
          ) : null}
        </div>
      </div>
      {editing ? (
        <EditBatch
          projectId={project._id}
          batchTaskId={batch.id}
          members={members}
          available={available}
          close={() => {
            setEditing(false)
          }}
        />
      ) : null}
      <BatchMembers rows={members} openCompetition={openCompetition} />
      {project.canUpdate ? (
        <div className="flex flex-wrap items-center gap-2">
          {blanks.length ? (
            <Button
              size="sm"
              onClick={() => {
                run("generate", blanks)
              }}
              variant="outline"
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
          <CompletePrintBatch
            id={batch.id}
            projectId={project._id}
            completion={completion}
            members={members}
            openCompetition={openCompetition}
          />
          <CancelPrintBatch
            id={batch.id}
            canCancel={data?.canCancel === true}
          />
        </div>
      ) : null}
    </section>
  )
}

function CompletePrintBatch({
  id,
  projectId,
  completion,
  members,
  openCompetition,
}: {
  id: Id<"tasks">
  projectId: Id<"projects">
  completion: BatchData["completion"] | null | undefined
  members: CompleteRow[]
  openCompetition: BatchProps["openCompetition"]
}) {
  const complete = useMutation(api.plugins.certificates.mutations.completeBatch)
  const [pending, setPending] = useState(false)
  const [showBlockers, setShowBlockers] = useState(false)
  const blockers = completion?.ready === false ? completion.blockers : []

  async function markOrdered() {
    if (completion?.ready !== true || pending) return
    setPending(true)
    try {
      await complete({
        projectId,
        batchTaskId: id,
        orderIds: completion.orderIds,
      })
      toast.success("Print batch and order tasks completed")
    } catch (caught) {
      toast.error(unknownErrorMessage(caught, { includeConvexError: true }))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="flex items-center gap-2">
      <Button
        size="sm"
        disabled={completion?.ready !== true || pending}
        onClick={() => {
          void markOrdered()
        }}
      >
        {pending ? <Spinner /> : null}
        Mark batch ordered
      </Button>
      {blockers.length > 0 ? (
        <Popover open={showBlockers} onOpenChange={setShowBlockers}>
          <PopoverTrigger asChild>
            <Button type="button" size="sm" variant="outline">
              <CircleAlertIcon />
              {blockers.length === 1
                ? "1 blocker"
                : `${String(blockers.length)} blockers`}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" aria-label="Batch blockers">
            <PopoverTitle>Batch blockers</PopoverTitle>
            <ul className="space-y-2">
              {blockers.map(({ flowId, name, reason }) => (
                <li key={flowId ?? id} className="grid gap-0.5">
                  {flowId !== null &&
                  members.some((member) => member.flowId === flowId) ? (
                    <button
                      type="button"
                      className="w-fit rounded-sm text-left font-medium underline underline-offset-2 focus-visible:outline-ring"
                      onClick={() => {
                        setShowBlockers(false)
                        openCompetition(flowId)
                      }}
                    >
                      {name}
                    </button>
                  ) : (
                    <Link
                      to="/tasks/$id"
                      params={{ id: flowId ?? id }}
                      className="w-fit rounded-sm font-medium underline underline-offset-2 focus-visible:outline-ring"
                    >
                      {name}
                    </Link>
                  )}
                  <span className="text-xs text-muted-foreground">
                    {reason}
                  </span>
                </li>
              ))}
            </ul>
          </PopoverContent>
        </Popover>
      ) : completion === undefined ? (
        <span role="status" className="text-xs text-muted-foreground">
          Checking batch readiness…
        </span>
      ) : completion === null ? (
        <span className="text-xs text-muted-foreground">Batch unavailable</span>
      ) : null}
    </div>
  )
}

function CancelPrintBatch({
  id,
  canCancel,
}: {
  id: Id<"tasks">
  canCancel: boolean
}) {
  const updateStatus = useMutation(api.tasks.mutations.setTaskStatus)
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function cancel() {
    if (!canCancel) return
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
            been ordered. Completed order tasks stay complete.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {!canCancel ? (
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
            disabled={pending || !canCancel}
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
