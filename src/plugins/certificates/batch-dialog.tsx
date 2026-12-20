import { LayersIcon, PackageCheckIcon, SparklesIcon } from "lucide-react"
import { useState } from "react"
import { useMutation, useQuery } from "convex/react"
import { toast } from "sonner"
import { api } from "@/convex/_generated/api"
import { unknownErrorMessage } from "@/convex/integrations/errorPayload"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import type { ProjectPageData } from "@/features/shared/page-data"
import { formatDate } from "@/lib/format/dates"
import { target, type BatchAction, type CompleteRow } from "./board"

const copy = {
  generate: {
    icon: SparklesIcon,
    title: "Generate Canva designs",
    description:
      "Create one certificate draft per competition. Open each design to review and share it before approval.",
    submit: "Generate designs",
    success: "Canva designs queued",
  },
  plan: {
    icon: LayersIcon,
    title: "Plan a print batch",
    description:
      "Create one project task for these competitions. It closes automatically when you record the last order in the batch.",
    submit: "Create batch task",
    success: "Batch task added to the project",
  },
  order: {
    icon: PackageCheckIcon,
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
  close,
}: {
  action: BatchAction
  rows: CompleteRow[]
  project: ProjectPageData
  close: (success: boolean) => void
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
  const [supplier, setSupplier] = useState("")
  const [reference, setReference] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const labels = copy[action]
  const Icon = labels.icon
  const earliest = rows
    .flatMap((row) =>
      row.details.dueDate !== null ? [row.details.dueDate] : []
    )
    .sort()[0]

  async function submit() {
    const args = { projectId: project._id, items: rows.map(target) }
    setError(null)
    setPending(true)
    try {
      switch (action) {
        case "generate":
          await generate(args)
          break
        case "plan":
          if (!selectedPhase) return
          await plan({ ...args, phaseId: selectedPhase._id })
          break
        case "order":
          await order({ ...args, supplier, reference })
          break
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
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) close(false)
      }}
    >
      <DialogContent
        className="max-h-[90dvh] gap-0 overflow-y-auto p-0 sm:max-w-md"
        showCloseButton={!pending}
      >
        <DialogHeader className="gap-1 border-b px-5 py-4 pr-12">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Icon className="size-4 text-primary" />
            {labels.title}
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            {labels.description}
          </DialogDescription>
        </DialogHeader>

        <form
          className="grid gap-4 p-5"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <ul className="max-h-44 divide-y overflow-auto rounded-lg border bg-muted/20">
            {rows.map((row) => (
              <li
                key={row.flowId}
                className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
              >
                <span className="truncate font-medium">{row.name}</span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {row.start !== null ? formatDate(row.start) : "Date TBC"}
                </span>
              </li>
            ))}
          </ul>

          {action === "plan" ? (
            <div className="grid gap-1.5">
              <label className="grid gap-1.5 text-xs font-medium text-muted-foreground">
                Project phase
                <NativeSelect
                  className="w-full text-foreground"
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
              </label>
              <p className="text-xs text-muted-foreground">
                {phases?.length === 0
                  ? "Add a phase under project tasks before planning a batch."
                  : earliest
                    ? `Due ${formatDate(earliest)}, the earliest order deadline.`
                    : "No order deadline set yet. You can add one on the task."}
              </p>
            </div>
          ) : null}

          {action === "order" ? (
            <div className="grid gap-3">
              <label className="grid gap-1.5 text-xs font-medium text-muted-foreground">
                Supplier
                <Input
                  required
                  maxLength={150}
                  value={supplier}
                  onChange={(event) => {
                    setSupplier(event.target.value)
                  }}
                  placeholder="Print supplier"
                  className="text-foreground"
                />
              </label>
              <label className="grid gap-1.5 text-xs font-medium text-muted-foreground">
                Order reference (optional)
                <Input
                  maxLength={150}
                  value={reference}
                  onChange={(event) => {
                    setReference(event.target.value)
                  }}
                  placeholder="Invoice or order number"
                  className="text-foreground"
                />
              </label>
            </div>
          ) : null}

          {error !== null ? (
            <p
              role="alert"
              className="rounded-md border border-destructive/25 bg-destructive/10 px-2.5 py-2 text-xs text-destructive"
            >
              {error}
            </p>
          ) : null}

          <DialogFooter className="gap-2 pt-1">
            <DialogClose asChild>
              <Button type="button" disabled={pending} variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button
              type="submit"
              disabled={
                pending ||
                (action === "plan" && !selectedPhase) ||
                (action === "order" && !supplier.trim())
              }
            >
              {pending ? "Saving…" : labels.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
