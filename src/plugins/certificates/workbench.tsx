import { useNavigate, useSearch } from "@tanstack/react-router"
import { usePaginatedQuery } from "convex/react"
import { AwardIcon } from "lucide-react"
import { useEffect, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { CertificateItem } from "./certificate-item"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { ResponsiveModal } from "@/components/ui/responsive-modal"
import { Spinner } from "@/components/ui/spinner"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { MAX_BATCH_SIZE } from "@/convex/plugins/certificates/constants"
import type { ProjectPageData } from "@/features/shared/page-data"
import { requireTaskId } from "@/lib/convex-ids"
import { BatchDialog } from "./batch-dialog"
import {
  boardActions,
  byDeadline,
  hasSteps,
  type BatchAction,
  type CompleteRow,
  type SelectionAction,
} from "./board"
import { CertificateDetails } from "./details"
import { LinkDesignDialog } from "./link-design-dialog"
import { PdfExportDialog } from "./pdf-export-dialog"
import { PlannedBatches } from "./planned-batches"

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

export default function CertificateWorkbench({
  project,
  actions,
}: {
  project: ProjectPageData
  actions: ReactNode
}) {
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

  const [checked, setChecked] = useState<Id<"tasks">[]>([])
  const [dialog, setDialog] = useState<Dialog | null>(null)

  function setBatchRoute(batchTaskId: Id<"tasks">) {
    void navigate({
      replace: true,
      resetScroll: false,
      search: (previous) => ({
        ...previous,
        workbenchTask: batchTaskId,
      }),
    })
  }

  function run(
    action: SelectionAction,
    rows: CompleteRow[],
    context?: { returnTo?: Id<"tasks"> }
  ) {
    const flowIds = rows.map((row) => row.flowId)
    setDialog(
      action === "pdf"
        ? { kind: "pdf", flowIds, ...context }
        : {
            kind: "batch",
            action,
            flowIds,
            batchTaskId: rows[0]?.details.batch?.id,
            ...context,
          }
    )
  }

  const hasActiveBatch = results.some((row) => row.details?.batch != null)
  const competitions = results
    .filter((row) => row.details?.batch == null)
    .sort(byDeadline)
  const canSelect = (row: CompleteRow) =>
    project.canUpdate && row.details.canEdit && row.details.canPlan
  const eligible = competitions.filter(hasSteps).filter(canSelect)
  const selected = eligible.filter((row) => checked.includes(row.flowId))
  const otherActions = boardActions(selected).filter(
    (item) => item.action !== "plan" && item.eligible === selected.length
  )

  function renderDialogs() {
    if (!dialog) return null
    const available = new Map(
      results.filter(hasSteps).map((row) => [row.flowId, row])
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
    if (
      dialog.kind === "pdf" &&
      (!project.canUpdate ||
        rows.length !== dialog.flowIds.length ||
        rows.some(
          (row) => !row.details.canEdit || row.details.canva?.designId == null
        ))
    )
      return unavailable
    return dialog.kind === "pdf" ? (
      <PdfExportDialog
        key={JSON.stringify(
          rows.map(({ flowId, details }) => [
            flowId,
            details.canva?.designId,
            details.pdfPage,
            details.pdfPageId,
          ])
        )}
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
        onCreated={setBatchRoute}
      />
    )
  }

  return (
    <Card className="col-span-full">
      <CardHeader>
        <CardTitle>Certificates</CardTitle>
        <CardAction>{actions}</CardAction>
      </CardHeader>
      <CardContent className="grid gap-3">
        <PlannedBatches
          rows={results}
          project={project}
          focusedId={activeBatchId}
          openCompetition={(flowId) => {
            setDialog({ kind: "details", flowId })
          }}
          run={run}
        />
        {!hasActiveBatch && status === "Exhausted" && competitions.length ? (
          <>
            {eligible.length ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium">
                  Select competitions for printing
                </h3>
                <Button
                  size="sm"
                  disabled={!selected.length}
                  onClick={() => {
                    run("plan", selected)
                  }}
                >
                  Review batch
                  {selected.length ? ` (${String(selected.length)})` : ""}
                </Button>
              </div>
            ) : null}
            <ul
              aria-label="Certificate competitions"
              className="max-h-80 divide-y overflow-y-auto"
            >
              {competitions.map((row) => (
                <CertificateItem
                  key={row.flowId}
                  row={row}
                  selected={checked.includes(row.flowId)}
                  selectionFull={selected.length >= MAX_BATCH_SIZE}
                  onSelect={
                    hasSteps(row) && canSelect(row)
                      ? (next) => {
                          setChecked(
                            next
                              ? [
                                  ...selected.map((item) => item.flowId),
                                  row.flowId,
                                ]
                              : checked.filter((id) => id !== row.flowId)
                          )
                        }
                      : undefined
                  }
                  openDetails={() => {
                    setDialog({ kind: "details", flowId: row.flowId })
                  }}
                />
              ))}
            </ul>
            {selected.length ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setChecked([])
                  }}
                >
                  Clear selection
                </Button>
                {selected.length >= MAX_BATCH_SIZE ? (
                  <span role="status" className="text-xs text-muted-foreground">
                    Batch limit reached
                  </span>
                ) : null}
                {otherActions.map(({ action, label }) => (
                  <Button
                    key={action}
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      run(action, selected)
                    }}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            ) : null}
          </>
        ) : status === "Exhausted" && !results.length ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <AwardIcon />
              </EmptyMedia>
              <EmptyTitle>No active certificate tasks</EmptyTitle>
              <EmptyDescription>
                Active competitions with the Podium Certificates flow appear
                here.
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

      {renderDialogs()}
    </Card>
  )
}
