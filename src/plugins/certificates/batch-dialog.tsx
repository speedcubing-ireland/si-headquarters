import { BatchMembers } from "./certificate-item"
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
import { PropertyButton as TaskDateSelector } from "@/components/data-selectors/task-date-selector"
import { PropertyButton as PhaseSelector } from "@/components/data-selectors/phase-selector"
import { ResponsiveModal } from "@/components/ui/responsive-modal"
import { Spinner } from "@/components/ui/spinner"
import type { Id } from "@/convex/_generated/dataModel"
import type { ProjectPageData } from "@/features/shared/page-data"
import { formatDate } from "@/lib/format/dates"
import {
  earliestOrderDeadline,
  boardActions,
  target,
  type BatchAction,
  type CompleteRow,
} from "./board"

const copy = {
  generate: {
    title: "Create certificate blanks",
    description:
      "Canva will create a copy of the certificate template for each competition and fill in its name.",
    submit: "Create blanks",
    success: "Creating certificate blanks in Canva",
  },
  plan: {
    title: "Review print batch",
    description: "The project task stays open until the orders are recorded.",
    submit: "Create batch and task",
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
  const [phase, setPhase] = useState<Id<"phases"> | null>(
    project.phaseId ?? null
  )
  const selectedPhase =
    phases?.find((p) => p._id === phase) ??
    (phases?.length === 1 ? phases[0] : undefined)
  const [name, setName] = useState<string>()
  const [assigneeId, setAssigneeId] = useState<Id<"users"> | null>(null)
  const [dueOverride, setDueOverride] = useState<string | null>()
  const [supplier, setSupplier] = useState("")
  const [reference, setReference] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const labels = copy[action]
  const earliest = earliestOrderDeadline(rows)
  const changedMembership = rows.length !== expectedCount
  const dueDate = dueOverride === undefined ? (earliest ?? null) : dueOverride
  const taskName =
    name ??
    (dueDate !== null
      ? `Order podium certificates · ${formatDate(dueDate)}`
      : "Order podium certificates")
  const allowed =
    boardActions(rows).some(
      (item) => item.action === action && item.eligible === rows.length
    ) &&
    (action !== "order" ||
      rows.every((row) => row.details.batch?.id === batchTaskId))
  const canSubmit =
    project.canUpdate &&
    allowed &&
    !changedMembership &&
    rows.length > 0 &&
    (action !== "plan" || (selectedPhase !== undefined && !!taskName.trim())) &&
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
            name: taskName.trim(),
            assigneeId,
            dueDate,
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
              {action === "plan" ? (
                <BatchMembers rows={rows} />
              ) : (
                <ul className="divide-y text-sm">
                  {rows.map((row) => (
                    <li key={row.flowId} className="py-2">
                      {row.name}
                    </li>
                  ))}
                </ul>
              )}

              {action === "plan" ? (
                <>
                  <Field>
                    <FieldLabel htmlFor="batch-name">
                      Linked task name
                    </FieldLabel>
                    <Input
                      id="batch-name"
                      disabled={pending}
                      required
                      maxLength={150}
                      placeholder="Order podium certificates · January print run"
                      value={taskName}
                      onChange={(event) => {
                        setName(event.target.value)
                      }}
                    />
                    <FieldDescription>
                      Use a name that everyone on the project can see.
                    </FieldDescription>
                  </Field>
                  <Field role="group" aria-labelledby="batch-phase-label">
                    <FieldTitle id="batch-phase-label">
                      Project phase
                    </FieldTitle>
                    <PhaseSelector
                      owner={{ type: "projects", id: project._id }}
                      selectedPhase={selectedPhase}
                      value={selectedPhase?._id}
                      disabled={
                        pending || phases === undefined || phases.length === 0
                      }
                      onChange={setPhase}
                    />
                    <FieldDescription>
                      {phases?.length === 0
                        ? "Add a phase under project tasks before planning a batch."
                        : selectedPhase
                          ? `Creates a task at the end of ${project.name} › ${selectedPhase.name}.`
                          : "Choose where the task belongs."}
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
                    <TaskDateSelector
                      id="batch-due"
                      disabled={pending}
                      value={dueDate}
                      onChange={setDueOverride}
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
                {action === "plan" ? "Back" : "Cancel"}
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
