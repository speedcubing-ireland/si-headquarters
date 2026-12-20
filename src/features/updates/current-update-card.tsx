import { api } from "@/convex/_generated/api"
import type { Doc } from "@/convex/_generated/dataModel"
import type { FunctionReturnType } from "convex/server"
import { useMutation } from "convex/react"
import { UpdateCard } from "@/features/updates/update-card"

type UpdatableObject = Doc<"objectUpdates">["object"]

export function CurrentUpdateCard({
  object,
  title,
  details,
}: {
  details: FunctionReturnType<typeof api.updates.queries.getCurrent> | undefined
  object: UpdatableObject
  title: string
}) {
  const setUpdate = useMutation(api.updates.mutations.setCurrent)
  const deleteUpdate = useMutation(api.updates.mutations.deleteCurrent)
  const toggleReaction = useMutation(api.updates.mutations.toggleReaction)
  if (details === undefined) {
    return null
  }

  return (
    <UpdateCard
      editorId={`${object.type}-update`}
      placeholder={`Add the ${title.toLowerCase()}...`}
      reactions={details.reactionCounts}
      title={title}
      update={
        details.update === null
          ? null
          : {
              ...details.update,
              author: details.author,
            }
      }
      onAdd={async (body) => {
        await setUpdate({ object, body })
      }}
      onDelete={() => {
        void deleteUpdate({ object })
      }}
      onToggleReaction={(emoji) => {
        if (details.update === null) return
        void toggleReaction({
          updateId: details.update._id,
          emoji,
        })
      }}
    />
  )
}
