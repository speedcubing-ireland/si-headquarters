import type { api } from "@/convex/_generated/api"
import type { TemplateVariableValue } from "@/convex/templates/validators"
import type { FunctionReturnType } from "convex/server"

export type TemplateVariableDefinition = FunctionReturnType<
  typeof api.templates.queries.listCompetitionTemplates
>[number]["variables"][number]

export type TemplateVariableFormValues = Record<
  string,
  TemplateVariableValue | undefined
>

export function getDefaultTemplateVariableValues(
  variables: readonly TemplateVariableDefinition[]
): TemplateVariableFormValues {
  const values: TemplateVariableFormValues = {}
  for (const variable of variables) {
    if (variable.defaultValue !== null) {
      values[variable.key] = variable.defaultValue
      continue
    }
    if (variable.type === "users") {
      values[variable.key] = []
    } else if (variable.type === "boolean") {
      values[variable.key] = false
    } else {
      values[variable.key] = ""
    }
  }
  return values
}

export function normalizeTemplateVariableValues(
  variables: readonly TemplateVariableDefinition[],
  values: TemplateVariableFormValues
): Record<string, TemplateVariableValue> {
  const normalized: Record<string, TemplateVariableValue> = {}

  for (const variable of variables) {
    const value = values[variable.key]
    if (variable.type === "users") {
      normalized[variable.key] = Array.isArray(value) ? value : []
      continue
    }
    if (variable.type === "number") {
      normalized[variable.key] =
        typeof value === "number"
          ? value
          : typeof value === "string" && value.length > 0
            ? Number(value)
            : null
      continue
    }
    if (variable.type === "boolean") {
      normalized[variable.key] = value === true
      continue
    }
    normalized[variable.key] =
      typeof value === "string" && value.length > 0 ? value : null
  }

  return normalized
}

export function requiredTemplateVariablesSatisfied(
  variables: readonly TemplateVariableDefinition[],
  values: TemplateVariableFormValues
) {
  return variables.every((variable) => {
    if (!variable.required) return true
    const value = values[variable.key]
    if (Array.isArray(value)) return value.length > 0
    return value !== undefined && value !== null && value !== ""
  })
}
