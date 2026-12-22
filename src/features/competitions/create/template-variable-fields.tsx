import { useId } from "react"
import { useQuery } from "convex/react"
import { z } from "zod"
import * as UserSelector from "@/components/data-selectors/user-selector"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import type { TemplateVariableValue } from "@/convex/templates/validators"
import type {
  TemplateVariableDefinition,
  TemplateVariableFormValues,
} from "./template-variable-values"

const userIdValue = z.custom<Id<"users">>(
  (value) => typeof value === "string" && value.length > 0
)
const userIdsValue = userIdValue.array()

function VariableInput({
  id,
  descriptionId,
  variable,
  value,
  teams,
  onChange,
}: {
  id: string
  descriptionId: string | undefined
  variable: TemplateVariableDefinition
  value: TemplateVariableValue | undefined
  teams: { _id: Id<"teams">; name: string }[] | undefined
  onChange: (value: TemplateVariableValue) => void
}) {
  switch (variable.type) {
    case "user": {
      const parsed = userIdValue.safeParse(value)
      return (
        <UserSelector.SinglePropertyButton
          value={parsed.success ? parsed.data : null}
          onChange={onChange}
        />
      )
    }
    case "users": {
      const parsed = userIdsValue.safeParse(value)
      return (
        <UserSelector.MultiPropertyButton
          value={parsed.success ? parsed.data : []}
          onChange={onChange}
        />
      )
    }
    case "team":
      return (
        <NativeSelect
          id={id}
          aria-describedby={descriptionId}
          required={variable.required}
          value={typeof value === "string" ? value : ""}
          onChange={(event) => {
            onChange(event.currentTarget.value)
          }}
        >
          <NativeSelectOption value="">None</NativeSelectOption>
          {teams?.map((team) => (
            <NativeSelectOption key={team._id} value={team.name}>
              {team.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      )
    case "boolean":
      return (
        <Checkbox
          id={id}
          aria-describedby={descriptionId}
          checked={value === true}
          onCheckedChange={(checked) => {
            onChange(checked === true)
          }}
        />
      )
    case "text":
    case "date":
    case "number":
      return (
        <Input
          id={id}
          aria-describedby={descriptionId}
          type={variable.type}
          step={variable.type === "number" ? "any" : undefined}
          required={variable.required}
          value={
            typeof value === "string" || typeof value === "number" ? value : ""
          }
          onChange={(event) => {
            onChange(event.currentTarget.value)
          }}
        />
      )
  }
}

export function TemplateVariableFields({
  onChange,
  values,
  variables,
}: {
  onChange: (key: string, value: TemplateVariableValue) => void
  values: TemplateVariableFormValues
  variables: readonly TemplateVariableDefinition[]
}) {
  const idPrefix = useId()
  const teams = useQuery(
    api.teams.queries.listForTaskFilters,
    variables.some((variable) => variable.type === "team") ? {} : "skip"
  )

  return (
    <div className="grid gap-4">
      {variables.map((variable) => {
        const id = `${idPrefix}-${variable.key}`
        const labelId = `${id}-label`
        const descriptionId =
          (variable.description?.length ?? 0) > 0
            ? `${id}-description`
            : undefined
        const hasPicker = variable.type === "user" || variable.type === "users"
        return (
          <Field
            key={variable.key}
            aria-labelledby={labelId}
            aria-describedby={descriptionId}
          >
            <FieldLabel id={labelId} htmlFor={hasPicker ? undefined : id}>
              {variable.label}
            </FieldLabel>
            <VariableInput
              id={id}
              descriptionId={descriptionId}
              variable={variable}
              value={values[variable.key]}
              teams={teams}
              onChange={(value) => {
                onChange(variable.key, value)
              }}
            />
            {descriptionId !== undefined ? (
              <FieldDescription id={descriptionId}>
                {variable.description}
              </FieldDescription>
            ) : null}
          </Field>
        )
      })}
    </div>
  )
}
