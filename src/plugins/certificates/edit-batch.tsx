import { useMutation } from "convex/react"
import { useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { ResponsiveModal } from "@/components/ui/responsive-modal"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { unknownErrorMessage } from "@/convex/integrations/errorPayload"
import { MAX_BATCH_SIZE } from "@/convex/plugins/certificates/constants"
import { target, type CompleteRow } from "./board"
import { CertificateItem } from "./certificate-item"

export function EditBatch({
  projectId,
  batchTaskId,
  members,
  available,
  close,
}: {
  projectId: Id<"projects">
  batchTaskId: Id<"tasks">
  members: CompleteRow[]
  available: CompleteRow[]
  close: () => void
}) {
  const update = useMutation(api.plugins.certificates.mutations.editBatch)
  const [original] = useState(() => members.map((row) => row.details.orderId))
  const [checked, setChecked] = useState(original)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const options = [...members, ...available]
  const selected = options.filter((row) =>
    checked.includes(row.details.orderId)
  )
  const stale =
    members.length !== original.length ||
    members.some((row) => !original.includes(row.details.orderId)) ||
    selected.length !== checked.length
  const changed =
    checked.length !== original.length ||
    checked.some((id) => !original.includes(id))

  async function save() {
    setSaving(true)
    setError(null)
    try {
      await update({
        projectId,
        batchTaskId,
        previousOrderIds: original,
        items: selected.map(target),
      })
      toast.success("Print batch updated")
      close()
    } catch (caught) {
      setError(unknownErrorMessage(caught, { includeConvexError: true }))
    } finally {
      setSaving(false)
    }
  }

  return (
    <ResponsiveModal.Root
      open
      onOpenChange={(open) => {
        if (!open && !saving) close()
      }}
    >
      <ResponsiveModal.Content showCloseButton={!saving}>
        <ResponsiveModal.Header>
          <ResponsiveModal.Title>Edit print batch</ResponsiveModal.Title>
          <ResponsiveModal.Description>
            Choose the competitions to print together. Removing a competition
            keeps its artwork.
          </ResponsiveModal.Description>
        </ResponsiveModal.Header>
        <ResponsiveModal.Body>
          <fieldset disabled={saving || stale}>
            <ul className="divide-y">
              {options.map((row) => {
                const id = row.details.orderId
                const locked =
                  row.details.orderStatus === "done" ||
                  row.details.orderStatus === "cancelled"
                return (
                  <CertificateItem
                    key={id}
                    row={row}
                    selected={checked.includes(id)}
                    selectionFull={checked.length >= MAX_BATCH_SIZE}
                    onSelect={
                      locked
                        ? undefined
                        : (next) => {
                            setChecked(
                              next
                                ? [...checked, id]
                                : checked.filter((other) => other !== id)
                            )
                          }
                    }
                  />
                )
              })}
            </ul>
          </fieldset>
          <FieldError>
            {stale ? "The batch changed. Close and reopen the editor." : error}
          </FieldError>
        </ResponsiveModal.Body>
        <ResponsiveModal.Footer>
          <Button variant="outline" disabled={saving} onClick={close}>
            Cancel
          </Button>
          <Button
            disabled={saving || stale || !changed || !selected.length}
            onClick={() => {
              void save()
            }}
          >
            {saving ? "Saving…" : `Save batch (${String(selected.length)})`}
          </Button>
        </ResponsiveModal.Footer>
      </ResponsiveModal.Content>
    </ResponsiveModal.Root>
  )
}
