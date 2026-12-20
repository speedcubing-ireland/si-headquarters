import { Badge } from "@/components/ui/badge"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { ConstructionIcon } from "lucide-react"

export function BlockIndicator({
  openBlockers,
  className,
}: {
  openBlockers: string[]
  className?: string
}) {
  if (openBlockers.length === 0) return null

  const tooltip = `Blocked by ${openBlockers.join(", ")}`

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge
          variant="destructive"
          className={cn("px-1.5", className)}
          aria-label={tooltip}
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
          }}
          onPointerDown={(event) => {
            event.stopPropagation()
          }}
        >
          <ConstructionIcon data-icon="inline-start" />
        </Badge>
      </TooltipTrigger>
      <TooltipContent side="top">{tooltip}</TooltipContent>
    </Tooltip>
  )
}
