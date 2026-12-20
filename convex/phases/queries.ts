import { competitionOrProjectRef } from "@/convex/utils"
import type { Doc } from "@/convex/_generated/dataModel"
import { query } from "@/convex/_generated/server"
import { requireScopedObjectForRead } from "@/convex/access/scopedObject"
import { listPhasesForOwner } from "@/convex/phases/model"
import { phaseColor } from "./validators"
import { v } from "convex/values"

const phaseRowFields = {
  _id: v.id("phases"),
  _creationTime: v.number(),
  name: v.string(),
  color: phaseColor,
  owner: competitionOrProjectRef,
  sortKey: v.string(),
}

function toPhaseRow(phase: Doc<"phases">) {
  return {
    _id: phase._id,
    _creationTime: phase._creationTime,
    name: phase.name,
    color: phase.color,
    owner: phase.owner,
    sortKey: phase.sortKey,
  }
}

export const listForOwner = query({
  args: {
    owner: competitionOrProjectRef,
  },
  returns: v.array(v.object(phaseRowFields)),
  handler: async (ctx, args) => {
    await requireScopedObjectForRead(ctx, args.owner)
    const phases = await listPhasesForOwner(ctx, args.owner)
    return phases.map(toPhaseRow)
  },
})
