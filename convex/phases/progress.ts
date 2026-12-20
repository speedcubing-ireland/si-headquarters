import type { Doc, Id } from "@/convex/_generated/dataModel"
import { phaseColor } from "@/convex/phases/validators"
import {
  buildPhaseTaskStatusViews,
  TaskStatusLoader,
  type StatusReadCtx,
} from "@/convex/tasks/status/resolver"
import { getProgress } from "@/convex/tasks/status/rules"
import { v } from "convex/values"

export const phaseSnapshotValidator = v.union(
  v.object({
    _id: v.id("phases"),
    name: v.string(),
    color: phaseColor,
  }),
  v.null()
)

export function phaseSnapshot(phaseDoc: Doc<"phases"> | null | undefined) {
  if (!phaseDoc) return null
  return {
    _id: phaseDoc._id,
    name: phaseDoc.name,
    color: phaseDoc.color,
  }
}

export const phaseProgressValidator = v.object({
  total: v.number(),
  done: v.number(),
  cancelled: v.number(),
  incomplete: v.number(),
  inProgress: v.number(),
  blocked: v.number(),
  completionPercent: v.number(),
})

export const currentPhaseProgressValidator = v.object({
  phase: phaseSnapshotValidator,
  progress: phaseProgressValidator,
})

export const NO_CURRENT_PHASE_PROGRESS = {
  phase: null,
  progress: {
    total: 0,
    done: 0,
    cancelled: 0,
    incomplete: 0,
    inProgress: 0,
    blocked: 0,
    completionPercent: 0,
  },
} as const

export async function isPhaseComplete(
  ctx: StatusReadCtx,
  phaseId: Id<"phases">
): Promise<boolean> {
  const views = await buildPhaseTaskStatusViews(
    new TaskStatusLoader(ctx),
    phaseId
  )
  return (
    getProgress(views.map(({ statusView }) => statusView.effectiveStatus))
      .incomplete === 0
  )
}
