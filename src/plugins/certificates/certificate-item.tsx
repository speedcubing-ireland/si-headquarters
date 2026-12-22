import { Link } from "@tanstack/react-router"
import { ChevronRightIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { formatDate } from "@/lib/format/dates"
import { certificateStatus, hasCanvaDesign, type Row } from "./board"
import { CertificatePreviewFrame } from "./preview-frame"

export function CertificateItem({
  row,
  selected,
  selectionFull,
  onSelect,
  openDetails,
}: {
  row: Row
  selected: boolean
  selectionFull: boolean
  onSelect?: (selected: boolean) => void
  openDetails?: () => void
}) {
  const name = (
    <span className="min-w-0 wrap-anywhere">
      {row.name}
      {row.start !== null ? (
        <span className="ml-2 inline-block text-xs font-normal text-muted-foreground">
          {formatDate(row.start)}
        </span>
      ) : null}
    </span>
  )
  return (
    <li className="flex items-center gap-3 text-sm">
      {onSelect ? (
        <Label className="min-w-0 flex-1 cursor-pointer gap-3 py-3">
          <Checkbox
            checked={selected}
            disabled={!selected && selectionFull}
            aria-label={`Select ${row.name}`}
            onCheckedChange={(value) => {
              onSelect(value === true)
            }}
          />
          {name}
        </Label>
      ) : !openDetails ? (
        <span className="min-w-0 flex-1 py-3">{name}</span>
      ) : row.details ? (
        <button
          className="min-w-0 flex-1 cursor-pointer py-3 text-left font-medium hover:underline"
          onClick={openDetails}
        >
          {name}
        </button>
      ) : (
        <Link
          to="/tasks/$id"
          params={{ id: row.flowId }}
          className="min-w-0 flex-1 py-3 font-medium hover:underline"
        >
          {name}
        </Link>
      )}
      <span className="text-right text-xs text-muted-foreground">
        {certificateStatus(row.details)}
      </span>
      {row.details && openDetails ? (
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={`Open ${row.name} certificate`}
          onClick={openDetails}
        >
          <ChevronRightIcon />
        </Button>
      ) : null}
    </li>
  )
}

export function BatchMembers({
  rows,
  openCompetition,
}: {
  rows: Row[]
  openCompetition?: (id: Row["flowId"]) => void
}) {
  const artwork = rows.filter(hasCanvaDesign)
  const missing = rows.filter((row) => !hasCanvaDesign(row))
  return (
    <ul
      aria-label="Competitions in this print batch"
      className="flex flex-wrap gap-3"
    >
      {[...artwork, ...missing].map((row) => {
        const d = row.details
        const open =
          openCompetition && d && row.inactiveReason === null
            ? () => {
                openCompetition(row.flowId)
              }
            : undefined
        const preview = hasCanvaDesign(row)
        const caption = (
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="text-sm font-medium wrap-anywhere">
              {row.name}
            </span>
            <span className="text-xs text-muted-foreground">
              {row.inactiveReason ?? certificateStatus(d)}
              {preview ? ` · Page ${String(row.details.pdfPage)}` : ""}
              {d?.dueDate != null && d.orderStatus !== "done"
                ? ` · Order by ${formatDate(d.dueDate)}`
                : ""}
            </span>
          </span>
        )
        return (
          <li
            key={row.flowId}
            className={
              preview
                ? "flex max-w-64 min-w-0 grow basis-48 flex-col gap-2"
                : "w-full"
            }
          >
            {preview ? (
              <CertificatePreviewFrame
                name={row.name}
                details={row.details}
                pageNumber={row.details.pdfPage}
                savedPageId={row.details.pdfPageId}
                openDetails={open}
              />
            ) : null}
            {open ? (
              <button
                type="button"
                className="flex w-full cursor-pointer items-center gap-2 text-left hover:underline"
                onClick={open}
              >
                {caption}
                <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
              </button>
            ) : (
              caption
            )}
          </li>
        )
      })}
    </ul>
  )
}
