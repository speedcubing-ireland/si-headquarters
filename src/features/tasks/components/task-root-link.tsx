import { Button } from "@/components/ui/button"
import { formatCompetitionShortcut } from "@/features/competitions/competition-shortcut"
import type { TaskBoardRow } from "@/convex/tasks/boardReader"
import { cn } from "@/lib/utils"
import { Link } from "@tanstack/react-router"

export function TaskRootLink({
  root,
  className,
}: {
  root: TaskBoardRow["root"]
  className?: string
}) {
  const competition = root.type === "competitions"
  const label = competition
    ? formatCompetitionShortcut(root.name, root.year)
    : root.name
  return (
    <Button
      variant="outline"
      size="sm"
      className={cn(
        "h-7 shrink-0 px-1.5 text-[11px] font-semibold tracking-tight whitespace-nowrap",
        competition && "font-mono",
        className
      )}
      asChild
    >
      <Link
        to={competition ? "/competitions/$id" : "/projects/$id"}
        params={{ id: root.id }}
        title={root.name}
        onClick={(event) => {
          event.stopPropagation()
        }}
      >
        {competition && !label ? "Comp" : label}
      </Link>
    </Button>
  )
}
