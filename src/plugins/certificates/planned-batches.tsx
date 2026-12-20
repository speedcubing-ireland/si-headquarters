import { Link } from "@tanstack/react-router"
import { FileDownIcon, LayersIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { groupBy } from "@/convex/utils"
import { hasCanvaDesign, type CompleteRow } from "./board"

export function PlannedBatches({
  rows,
  canUpdate,
  record,
  exportPdfs,
}: {
  rows: CompleteRow[]
  canUpdate: boolean
  record: (rows: CompleteRow[]) => void
  exportPdfs: (rows: CompleteRow[]) => void
}) {
  const plans = groupBy(
    rows.filter(
      (row) =>
        row.details.batch !== null &&
        row.details.orderStatus !== "done" &&
        row.details.orderStatus !== "cancelled"
    ),
    (row) => row.details.batch?.id
  )
  if (plans.size === 0) return null
  return (
    <div className="grid gap-2 border-b bg-muted/20 px-4 py-3">
      <div className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
        <LayersIcon className="size-3.5" />
        Planned print batches
      </div>
      <ul aria-label="Planned print batches" className="grid gap-2">
        {[...plans.values()].map((members) => {
          const batch = members[0].details.batch
          if (!batch) return null
          const ready = members.every(
            (row) => row.details.canOrder && row.details.canEdit
          )
          const exportable = members.filter(hasCanvaDesign)
          return (
            <li
              key={batch.id}
              className="flex flex-wrap items-center gap-3 rounded-lg border bg-card px-3 py-2.5"
            >
              <div className="grid min-w-44 flex-1 gap-0.5">
                <Link
                  className="truncate text-sm font-medium hover:underline"
                  to="/tasks/$id"
                  params={{ id: batch.id }}
                >
                  {batch.name} ↗
                </Link>
                <span className="text-xs wrap-anywhere text-muted-foreground">
                  {members.map((row) => row.name).join(" · ")}
                </span>
              </div>
              <span className="text-xs text-muted-foreground tabular-nums">
                {members.filter((row) => row.details.canOrder).length}/
                {members.length} ready
              </span>
              <div className="flex items-center gap-1.5">
                {exportable.length > 0 && canUpdate ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      exportPdfs(exportable)
                    }}
                  >
                    <FileDownIcon />
                    PDFs
                  </Button>
                ) : null}
                {ready && canUpdate ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      record(members)
                    }}
                  >
                    Record order
                  </Button>
                ) : null}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
