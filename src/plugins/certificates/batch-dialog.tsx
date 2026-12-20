import { useState } from "react"
import { useMutation, useQuery } from "convex/react"
import { toast } from "sonner"
import { api } from "@/convex/_generated/api"
import { unknownErrorMessage } from "@/convex/integrations/errorPayload"
import { SinglePropertyButton } from "@/components/data-selectors/user-selector"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { ResponsiveModal } from "@/components/ui/responsive-modal"
import { Spinner } from "@/components/ui/spinner"
import type { Id } from "@/convex/_generated/dataModel"
import type { ProjectPageData } from "@/features/shared/page-data"
import { formatDate } from "@/lib/format/dates"
import {
  earliestOrderDeadline,
  orderLabel,
  target,
  type BatchAction,
  type CompleteRow,
} from "./board"

const copy = {
  generate: {
    title: "Generate Canva designs",
    description:
      "Create one certificate draft per competition. Open each design to review and share it before approval.",
    submit: "Generate designs",
    success: "Canva designs queued",
  },
  plan: {
    title: "Create print batch",
    description:
      "Create one project task to coordinate these orders. The competition tasks stay where they are.",
    submit: "Create print batch",
    success: "Print batch created",
  },
  order: {
    title: "Record a print order",
    description:
      "Confirm once you have placed this order with the supplier. This completes the selected order tasks without sending anything externally.",
    submit: "Record order",
    success: "Order recorded",
  },
}

export function BatchDialog({
  action,
  rows,
  project,
  expectedCount,
  batchTaskId,
  close,
  onCreated,
}: {
  action: BatchAction
  rows: CompleteRow[]
  project: ProjectPageData
  expectedCount: number
  batchTaskId?: Id<"tasks">
  close: (success: boolean) => void
  onCreated: (id: Id<"tasks">) => void
}) {
  const generate = useMutation(api.plugins.certificates.mutations.generate)
  const plan = useMutation(api.plugins.certificates.mutations.planBatch)
  const order = useMutation(api.plugins.certificates.mutations.recordOrder)
  const phases = useQuery(
    api.phases.queries.listForOwner,
    action === "plan"
      ? { owner: { type: "projects", id: project._id } }
      : "skip"
  )
  const [phase, setPhase] = useState<string>(project.phaseId ?? "")
  const selectedPhase =
    phases?.find((p) => p._id === phase) ??
    (phases?.length === 1 ? phases[0] : undefined)
  const [name, setName] = useState("")
  const [assigneeId, setAssigneeId] = useState<Id<"users"> | null>(null)
  const [dueOverride, setDueOverride] = useState<string>()
  const [supplier, setSupplier] = useState("")
  const [reference, setReference] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const labels = copy[action]
  const earliest = earliestOrderDeadline(rows)
  const changedMembership = rows.length !== expectedCount
  const allowed =
    action === "generate"
      ? rows.every((row) => row.details.canGenerate && row.details.canEdit)
      : action === "plan"
        ? rows.every((row) => row.details.canPlan && row.details.canEdit)
        : rows.every((row) => row.details.canOrder && row.details.canEdit)
  const canSubmit =
    project.canUpdate &&
    allowed &&
    !changedMembership &&
    rows.length > 0 &&
    (action !== "plan" || (selectedPhase !== undefined && !!name.trim())) &&
    (action !== "order" || !!supplier.trim())

  async function submit() {
    if (pending || !canSubmit) return
    const args = { projectId: project._id, items: rows.map(target) }
    setError(null)
    setPending(true)
    try {
      switch (action) {
        case "generate":
          await generate(args)
          break
        case "plan": {
          if (!selectedPhase) return
          const id = await plan({
            ...args,
            phaseId: selectedPhase._id,
            name: name.trim(),
            assigneeId,
            dueDate:
              dueOverride === undefined ? undefined : dueOverride || null,
          })
          onCreated(id)
          break
        }
        case "order": {
          const outcome = await order({
            ...args,
            supplier,
            reference,
            batchTaskId,
          })
          if (outcome.openBatchTaskIds.length > 0) {
            toast.success(
              "Order recorded. The project task still has open work."
            )
            close(true)
            return
          }
          break
        }
      }
      toast.success(labels.success)
      close(true)
    } catch (caught) {
      setError(unknownErrorMessage(caught, { includeConvexError: true }))
    } finally {
      setPending(false)
    }
  }

  return (
    <ResponsiveModal.Root
      open
      onOpenChange={(open) => {
        if (!open && !pending) close(false)
      }}
    >
      <ResponsiveModal.Content
        desktopClassName="sm:max-w-md"
        showCloseButton={!pending}
      >
        <ResponsiveModal.Form
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <ResponsiveModal.Header>
            <ResponsiveModal.Title>{labels.title}</ResponsiveModal.Title>
            <ResponsiveModal.Description>
              {labels.description}
            </ResponsiveModal.Description>
          </ResponsiveModal.Header>

          <ResponsiveModal.Body>
            <FieldGroup>
              <ul className="max-h-44 divide-y overflow-auto rounded-lg border bg-muted/20">
                {rows.map((row) => (
                  <li
                    key={row.flowId}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <span className="truncate font-medium">{row.name}</span>
                    <span className="shrink-0 text-muted-foreground tabular-nums">
                      {action === "plan"
                        ? row.details.dueDate !== null
                          ? `Order by ${formatDate(row.details.dueDate)}`
                          : orderLabel(row.details)
                        : row.start !== null
                          ? formatDate(row.start)
                          : "Date TBC"}
                    </span>
                  </li>
                ))}
              </ul>

              {action === "plan" ? (
                <>
                  <Field>
                    <FieldLabel htmlFor="batch-name">Task name</FieldLabel>
                    <Input
                      id="batch-name"
                      disabled={pending}
                      required
                      maxLength={150}
                      placeholder="Order podium certificates · January print run"
                      value={name}
                      onChange={(event) => {
                        setName(event.target.value)
                      }}
                    />
                    <FieldDescription>
                      Use a name that everyone on the project can see.
                    </FieldDescription>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="batch-phase">Project phase</FieldLabel>
                    <NativeSelect
                      id="batch-phase"
                      disabled={pending}
                      className="w-full"
                      value={selectedPhase?._id ?? ""}
                      onChange={(event) => {
                        setPhase(event.target.value)
                      }}
                      required
                    >
                      <NativeSelectOption value="">
                        {phases === undefined
                          ? "Loading phases…"
                          : "Choose a phase"}
                      </NativeSelectOption>
                      {phases?.map((p) => (
                        <NativeSelectOption key={p._id} value={p._id}>
                          {p.name}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                    <FieldDescription>
                      {phases?.length === 0
                        ? "Add a phase under project tasks before planning a batch."
                        : selectedPhase
                          ? `${project.name} › ${selectedPhase.name}`
                          : project.name}
                    </FieldDescription>
                  </Field>
                  <Field role="group" aria-labelledby="batch-assignee-label">
                    <FieldTitle id="batch-assignee-label">Assignee</FieldTitle>
                    <SinglePropertyButton
                      value={assigneeId}
                      disabled={pending}
                      scope={{ type: "projects", id: project._id }}
                      onChange={setAssigneeId}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="batch-due">Task due date</FieldLabel>
                    <Input
                      id="batch-due"
                      disabled={pending}
                      type="date"
                      value={dueOverride ?? earliest ?? ""}
                      onChange={(event) => {
                        setDueOverride(event.target.value)
                      }}
                    />
                    <FieldDescription>
                      {earliest !== undefined
                        ? `Earliest competition order deadline: ${formatDate(earliest)}.`
                        : "No competition order deadlines are set."}
                    </FieldDescription>
                  </Field>
                </>
              ) : null}

              {action === "order" ? (
                <>
                  <Field>
                    <FieldLabel htmlFor="batch-supplier">Supplier</FieldLabel>
                    <Input
                      id="batch-supplier"
                      disabled={pending}
                      required
                      maxLength={150}
                      value={supplier}
                      onChange={(event) => {
                        setSupplier(event.target.value)
                      }}
                      placeholder="Print supplier"
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="batch-reference">
                      Order reference (optional)
                    </FieldLabel>
                    <Input
                      id="batch-reference"
                      disabled={pending}
                      maxLength={150}
                      value={reference}
                      onChange={(event) => {
                        setReference(event.target.value)
                      }}
                      placeholder="Invoice or order number"
                    />
                  </Field>
                </>
              ) : null}

              <FieldError>
                {error ??
                  (changedMembership || !allowed
                    ? "The selection has changed or is no longer eligible. Close this dialog and check the competitions."
                    : null)}
              </FieldError>
            </FieldGroup>
          </ResponsiveModal.Body>

          <ResponsiveModal.Footer>
            <ResponsiveModal.Close asChild>
              <Button type="button" disabled={pending} variant="outline">
                Cancel
              </Button>
            </ResponsiveModal.Close>
            <Button type="submit" disabled={pending || !canSubmit}>
              {pending ? <Spinner /> : null}
              {pending ? "Saving…" : labels.submit}
            </Button>
          </ResponsiveModal.Footer>
        </ResponsiveModal.Form>
      </ResponsiveModal.Content>
    </ResponsiveModal.Root>
  )
}
