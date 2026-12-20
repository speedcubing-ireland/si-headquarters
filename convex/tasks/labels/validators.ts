import { v } from "convex/values"
import { TASK_LABEL_COLORS } from "./constants"

export const taskLabelsFields = {
  code: v.string(),
  name: v.string(),
  color: v.union(...TASK_LABEL_COLORS.map((color) => v.literal(color))),
}

export const taskLabelAssignments = {
  phaseId: v.id("phases"),
  taskId: v.id("tasks"),
  labelId: v.id("taskLabels"),
}
