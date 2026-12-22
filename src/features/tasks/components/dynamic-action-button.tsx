import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { api } from "@/convex/_generated/api"
import { useMutation } from "convex/react"
import type { TaskPageData } from "@/features/shared/page-data"
import { HandIcon, Undo2Icon, VibrateIcon } from "lucide-react"
import { toast } from "sonner"

type NudgeEligibility = TaskPageData["nudgeEligibility"]

function nudgeDisabledMessage(eligibility: NudgeEligibility): string | null {
  if (eligibility.canNudge) return null

  switch (eligibility.reason) {
    case "claimed":
      return "You claimed this task, so there is nobody else to nudge."
    case "cooldown":
      return "This assignee was nudged recently. Try again in 24 hours."
    case "complete":
      return "This task is already complete."
    case "no_assignees":
      return null
  }
}

export default function DynamicActionButton({
  task,
  assignees,
  statusView,
  nudgeEligibility,
}: TaskPageData) {
  const claimTask = useMutation(api.tasks.mutations.claimTask)
  const reopenTask = useMutation(api.tasks.mutations.reopenTask)
  const nudgeTask = useMutation(api.notifications.nudge.nudgeTask)
  if (statusView.availableActions.includes("reopen")) {
    return (
      <Button
        size="lg"
        onClick={() => {
          void reopenTask({ id: task._id })
        }}
      >
        <Undo2Icon />
        Reopen
      </Button>
    )
  }

  if (assignees.mode !== "assigned") {
    return (
      <Button
        size="lg"
        onClick={() => {
          void claimTask({ id: task._id })
        }}
      >
        <HandIcon />
        Claim
      </Button>
    )
  }

  const canNudge = nudgeEligibility.canNudge
  const disabledMessage = nudgeDisabledMessage(nudgeEligibility)

  const nudgeButton = (
    <Button
      size="lg"
      disabled={!canNudge}
      onClick={() => {
        void (async () => {
          try {
            const { heldByPause } = await nudgeTask({ taskId: task._id })
            toast.success(
              heldByPause
                ? "Nudge saved. It will be delivered when the Discord pause ends."
                : "Nudge sent."
            )
          } catch (error) {
            toast.error(
              error instanceof Error ? error.message : "Could not send nudge."
            )
          }
        })()
      }}
    >
      <VibrateIcon />
      Nudge
    </Button>
  )

  if (disabledMessage === null) {
    return nudgeButton
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">{nudgeButton}</span>
      </TooltipTrigger>
      <TooltipContent>{disabledMessage}</TooltipContent>
    </Tooltip>
  )
}
