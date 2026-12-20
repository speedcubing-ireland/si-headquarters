import { Link } from "@tanstack/react-router"
import { ArrowUpRightIcon, FileDownIcon, LayersIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item"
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
    <div className="grid gap-2 border-b bg-muted/20 px-4 py-3 @md/wb:px-5">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <LayersIcon className="size-3.5" />
        Planned print batches
      </div>
      <ItemGroup aria-label="Planned print batches" className="gap-2">
        {[...plans.values()].map((members) => {
          const batch = members[0].details.batch
          if (!batch) return null
          const ready = members.every(
            (row) => row.details.canOrder && row.details.canEdit
          )
          const exportable = members.filter(hasCanvaDesign)
          return (
            <Item
              key={batch.id}
              variant="outline"
              size="sm"
              className="bg-card"
            >
              <ItemContent className="min-w-44 gap-0.5">
                <ItemTitle>
                  <Link
                    className="inline-flex items-center gap-1 hover:underline"
                    to="/tasks/$id"
                    params={{ id: batch.id }}
                  >
                    <span className="truncate">{batch.name}</span>
                    <ArrowUpRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
                  </Link>
                </ItemTitle>
                <ItemDescription className="line-clamp-none text-xs wrap-anywhere">
                  {members.map((row) => row.name).join(" · ")}
                </ItemDescription>
              </ItemContent>
              <ItemActions className="flex-wrap">
                <Badge variant="outline" className="tabular-nums">
                  {members.filter((row) => row.details.canOrder).length}/
                  {members.length} ready
                </Badge>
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
              </ItemActions>
            </Item>
          )
        })}
      </ItemGroup>
    </div>
  )
}
