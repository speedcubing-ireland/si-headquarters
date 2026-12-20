import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { usePaginatedQuery } from "convex/react"
import { AwardIcon, SearchIcon } from "lucide-react"
import { useEffect, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
} from "@/components/ui/item"
import { ResponsiveModal } from "@/components/ui/responsive-modal"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { Spinner } from "@/components/ui/spinner"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { MAX_BATCH_SIZE } from "@/convex/plugins/certificates/constants"
import type { ProjectPageData } from "@/features/shared/page-data"
import { useConfiguredToday } from "@/hooks/use-configured-today"
import { requireTaskId } from "@/lib/convex-ids"
import { formatDate } from "@/lib/format/dates"
import { BatchDialog } from "./batch-dialog"
import {
  approvalLabel,
  boardActions,
  byDeadline,
  deadlineState,
  designStage,
  filters,
  hasSteps,
  matchesFilter,
  orderLabel,
  type BatchAction,
  type CompleteRow,
  type Filter,
  type Row,
  type SelectionAction,
} from "./board"
import { CertificateDetails } from "./details"
import { LinkDesignDialog } from "./link-design-dialog"
import { PdfExportDialog } from "./pdf-export-dialog"
import { BatchDetails, PlannedBatches } from "./planned-batches"

const pageSize = 30

type Dialog =
  | { kind: "details"; flowId: Id<"tasks"> }
  | { kind: "link"; flowId: Id<"tasks"> }
  | { kind: "pdf"; flowIds: Id<"tasks">[]; returnTo?: Id<"tasks"> }
  | {
      kind: "batch"
      action: BatchAction
      batchTaskId?: Id<"tasks">
      flowIds: Id<"tasks">[]
      returnTo?: Id<"tasks">
    }

function SelectionActions({
  rows,
  onAction,
  clear,
}: {
  rows: CompleteRow[]
  onAction: (action: SelectionAction, rows: CompleteRow[]) => void
  clear: () => void
}) {
  const actions = boardActions(rows)
  return (
    <div className="grid gap-2 rounded-md border p-3">
      <div className="flex items-center justify-between gap-2">
        <p aria-live="polite" className="text-sm font-medium">
          {rows.length} selected
        </p>
        <Button type="button" size="sm" variant="ghost" onClick={clear}>
          Clear selection
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        {actions.map(({ action, label, eligible }) => (
          <Button
            key={action}
            type="button"
            size="sm"
            variant="outline"
            disabled={eligible !== rows.length}
            onClick={() => {
              onAction(action, rows)
            }}
          >
            {label}
            {eligible < rows.length
              ? ` (${String(eligible)}/${String(rows.length)})`
              : null}
          </Button>
        ))}
      </div>
      {actions.some(({ eligible }) => eligible !== rows.length) ? (
        <p className="text-xs text-muted-foreground">
          Each action needs every selected competition to be eligible. Open a
          competition for details or change your selection.
        </p>
      ) : null}
    </div>
  )
}

function QueueRow({
  row,
  today,
  canSelect,
  selected,
  selectionFull,
  onSelect,
  openDetails,
  openBatch,
}: {
  row: Row
  today: string
  canSelect: boolean
  selected: boolean
  selectionFull: boolean
  onSelect: (selected: boolean) => void
  openDetails: () => void
  openBatch: (id: Id<"tasks">) => void
}) {
  const d = row.details
  const deadline = d ? deadlineState(d, today) : "closed"
  const batch = d?.batch
  return (
    <Item
      role="listitem"
      size="sm"
      className="items-start rounded-none border-x-0 border-t-0 border-b border-border px-0 last:border-b-0"
    >
      {canSelect ? (
        <Checkbox
          className="mt-1"
          checked={selected}
          disabled={!selected && selectionFull}
          aria-label={`Select ${row.name}`}
          onCheckedChange={(next) => {
            onSelect(next === true)
          }}
        />
      ) : null}
      <ItemContent className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          {d ? (
            <Button
              type="button"
              variant="link"
              className="h-auto p-0 text-left font-semibold whitespace-normal text-foreground"
              onClick={openDetails}
            >
              {row.name}
            </Button>
          ) : (
            <Link
              to="/tasks/$id"
              params={{ id: row.flowId }}
              className="font-semibold underline-offset-4 hover:underline"
            >
              {row.name}
            </Link>
          )}
          <span className="text-xs text-muted-foreground">
            {row.start === null
              ? "Competition date TBC"
              : formatDate(row.start)}
          </span>
        </div>
        {d ? (
          <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            <div className="flex gap-1">
              <dt className="text-muted-foreground">Design:</dt>
              <dd>{designStage(d).label}</dd>
            </div>
            <div className="flex gap-1">
              <dt className="text-muted-foreground">Approval:</dt>
              <dd>{approvalLabel(d)}</dd>
            </div>
            {deadline !== "closed" ? (
              <div className="flex gap-1">
                <dt className="text-muted-foreground">Order by:</dt>
                <dd
                  className={
                    deadline === "overdue" ? "text-destructive" : undefined
                  }
                >
                  {d.dueDate === null ? "Not set" : formatDate(d.dueDate)}
                  {deadline === "overdue" ? " (overdue)" : null}
                  {deadline === "soon" ? " (within 7 days)" : null}
                </dd>
              </div>
            ) : null}
            <div className="flex gap-1">
              <dt className="text-muted-foreground">Order:</dt>
              <dd>{orderLabel(d)}</dd>
            </div>
          </dl>
        ) : (
          <ItemDescription>
            Certificate steps missing. Open the source task.
          </ItemDescription>
        )}
        {batch ? (
          <Button
            type="button"
            variant="link"
            size="xs"
            className="h-auto w-fit p-0"
            onClick={() => {
              openBatch(batch.id)
            }}
          >
            {batch.name}
          </Button>
        ) : null}
      </ItemContent>
    </Item>
  )
}

export default function CertificateWorkbench({
  project,
  actions,
}: {
  project: ProjectPageData
  actions: ReactNode
}) {
  const today = useConfiguredToday()
  const navigate = useNavigate({ from: "/projects/$id" })
  const { workbenchTask } = useSearch({ from: "/projects/$id" })
  const activeBatchId =
    workbenchTask !== undefined ? requireTaskId(workbenchTask) : null

  const { results, status, loadMore } = usePaginatedQuery(
    api.plugins.certificates.queries.list,
    { projectId: project._id },
    { initialNumItems: pageSize }
  )
  useEffect(() => {
    if (status === "CanLoadMore") loadMore(pageSize)
  }, [status, loadMore])

  const [filter, setFilter] = useState<Filter>("All")
  const [search, setSearch] = useState("")
  const [checked, setChecked] = useState<Id<"tasks">[]>([])
  const [dialog, setDialog] = useState<Dialog | null>(null)

  function setBatchRoute(batchTaskId: Id<"tasks"> | null) {
    void navigate({
      replace: batchTaskId === null,
      resetScroll: false,
      search: (previous) => ({
        ...previous,
        workbenchTask: batchTaskId ?? undefined,
      }),
    })
  }

  function run(
    action: SelectionAction,
    rows: CompleteRow[],
    context?: { returnTo?: Id<"tasks">; batchTaskId?: Id<"tasks"> }
  ) {
    const flowIds = rows.map((row) => row.flowId)
    setDialog(
      action === "pdf"
        ? { kind: "pdf", flowIds, ...context }
        : { kind: "batch", action, flowIds, ...context }
    )
  }

  const needle = search.trim().toLowerCase()
  const visible = results
    .filter((row) =>
      [
        row.name,
        row.details?.purchase?.supplier,
        row.details?.purchase?.reference,
      ].some((value) => value?.toLowerCase().includes(needle) === true)
    )
    .filter((row) => matchesFilter(row.details, filter, today))
    .sort(byDeadline)
  const selectable = (row: Row) =>
    project.canUpdate &&
    row.details?.canEdit === true &&
    hasSteps(row) &&
    boardActions([row]).some((action) => action.eligible > 0)

  const selected = visible
    .filter(hasSteps)
    .filter((row) => checked.includes(row.flowId) && selectable(row))

  // Resolve the IDs against the current query, including any rows in the open
  // batch that are outside the queue (for example a completed competition).
  function renderDialogs(batchRows: CompleteRow[]) {
    if (!dialog) return null
    const available = new Map(
      [...results.filter(hasSteps), ...batchRows].map((row) => [
        row.flowId,
        row,
      ])
    )
    const lookup = (id: Id<"tasks">) => available.get(id)
    const close = () => {
      setDialog(null)
    }
    const back = (flowId: Id<"tasks"> | undefined) => {
      setDialog(flowId && lookup(flowId) ? { kind: "details", flowId } : null)
    }
    const unavailable = (
      <ResponsiveModal.Root
        open
        onOpenChange={(open) => {
          if (!open) close()
        }}
      >
        <ResponsiveModal.Content>
          <ResponsiveModal.Header>
            <ResponsiveModal.Title>Selection changed</ResponsiveModal.Title>
            <ResponsiveModal.Description>
              One or more competitions are no longer available. Return to the
              queue and check your selection.
            </ResponsiveModal.Description>
          </ResponsiveModal.Header>
          <ResponsiveModal.Footer>
            <ResponsiveModal.Close asChild>
              <Button type="button" variant="outline">
                Close
              </Button>
            </ResponsiveModal.Close>
          </ResponsiveModal.Footer>
        </ResponsiveModal.Content>
      </ResponsiveModal.Root>
    )
    if (dialog.kind === "details" || dialog.kind === "link") {
      const row = lookup(dialog.flowId)
      if (!row) return unavailable
      if (dialog.kind === "link") {
        return row.details.canva ? (
          <LinkDesignDialog
            integrationId={row.details.canva.id}
            competitionName={row.name}
            close={() => {
              back(row.flowId)
            }}
          />
        ) : (
          unavailable
        )
      }
      const group = row.details.purchase?.groupId
      return (
        <CertificateDetails
          key={row.flowId}
          projectId={project._id}
          row={row}
          editable={project.canUpdate && row.details.canEdit}
          companions={
            group !== undefined
              ? results
                  .filter(
                    (other) =>
                      other.flowId !== row.flowId &&
                      other.details?.purchase?.groupId === group
                  )
                  .map((other) => other.name)
              : []
          }
          close={close}
          onAction={(action) => {
            run(action, [row], { returnTo: row.flowId })
          }}
          onExportPdf={() => {
            run("pdf", [row], { returnTo: row.flowId })
          }}
          onLinkDesign={() => {
            setDialog({ kind: "link", flowId: row.flowId })
          }}
        />
      )
    }
    const rows = dialog.flowIds.flatMap((id) => {
      const row = lookup(id)
      return row ? [row] : []
    })
    if (dialog.kind === "pdf" && rows.length !== dialog.flowIds.length)
      return unavailable
    return dialog.kind === "pdf" ? (
      <PdfExportDialog
        rows={rows}
        project={project}
        close={() => {
          back(dialog.returnTo)
        }}
        onEditPage={(row) => {
          setDialog({ kind: "details", flowId: row.flowId })
        }}
      />
    ) : (
      <BatchDialog
        action={dialog.action}
        rows={rows}
        expectedCount={dialog.flowIds.length}
        batchTaskId={dialog.batchTaskId}
        project={project}
        close={(success) => {
          if (success) {
            close()
            setChecked([])
          } else {
            back(dialog.returnTo)
          }
        }}
        onCreated={(id) => {
          setBatchRoute(id)
        }}
      />
    )
  }

  return (
    <Card className="col-span-full">
      <CardHeader>
        <CardTitle>Certificates</CardTitle>
        <CardAction>{actions}</CardAction>
      </CardHeader>
      <CardContent className="grid gap-4">
        <PlannedBatches rows={results} open={setBatchRoute} />

        <div className="flex flex-wrap items-center gap-2">
          <InputGroup className="min-w-40 flex-1">
            <InputGroupAddon align="inline-start">
              <SearchIcon aria-hidden />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              aria-label="Search competitions and suppliers"
              placeholder="Search competitions…"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setChecked([])
              }}
            />
          </InputGroup>
          <NativeSelect
            aria-label="Filter certificate competitions"
            value={filter}
            onChange={(event) => {
              const next = filters.find((value) => value === event.target.value)
              if (next) setFilter(next)
              setChecked([])
            }}
          >
            {filters.map((value) => (
              <NativeSelectOption key={value} value={value}>
                {value}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>

        {selected.length > 0 ? (
          <SelectionActions
            rows={selected}
            onAction={run}
            clear={() => {
              setChecked([])
            }}
          />
        ) : project.canUpdate && visible.some(selectable) ? (
          <p className="text-sm text-muted-foreground">
            Select competitions to create a print batch or take another action.
          </p>
        ) : null}
        {visible.length > 0 ? (
          <ItemGroup aria-label="Certificate competitions" className="gap-0">
            {visible.map((row) => {
              const canSelect = selectable(row)
              const isSelected = canSelect && checked.includes(row.flowId)
              return (
                <QueueRow
                  key={row.flowId}
                  row={row}
                  today={today}
                  canSelect={canSelect}
                  selected={isSelected}
                  selectionFull={selected.length >= MAX_BATCH_SIZE}
                  onSelect={(next) => {
                    setChecked((previous) =>
                      next
                        ? [...previous, row.flowId]
                        : previous.filter((id) => id !== row.flowId)
                    )
                  }}
                  openDetails={() => {
                    setDialog({ kind: "details", flowId: row.flowId })
                  }}
                  openBatch={setBatchRoute}
                />
              )
            })}
          </ItemGroup>
        ) : status === "Exhausted" ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <AwardIcon />
              </EmptyMedia>
              <EmptyTitle>
                {results.length
                  ? "No matching competitions"
                  : "No active certificate tasks"}
              </EmptyTitle>
              <EmptyDescription>
                {results.length
                  ? "Try changing the search or filter."
                  : "Active competitions with the Podium Certificates flow appear here."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : null}
        {status !== "Exhausted" ? (
          <p
            role="status"
            className="flex items-center gap-2 text-sm text-muted-foreground"
          >
            <Spinner />
            Loading competitions…
          </p>
        ) : null}
      </CardContent>

      {activeBatchId ? (
        <BatchDetails
          project={project}
          batchTaskId={activeBatchId}
          dialogOpen={dialog !== null}
          close={() => {
            setDialog(null)
            setBatchRoute(null)
          }}
          openCompetition={(flowId) => {
            setDialog({ kind: "details", flowId })
          }}
          run={(action, rows) => {
            run(
              action,
              rows,
              action === "order" ? { batchTaskId: activeBatchId } : undefined
            )
          }}
        >
          {renderDialogs}
        </BatchDetails>
      ) : (
        renderDialogs([])
      )}
    </Card>
  )
}
