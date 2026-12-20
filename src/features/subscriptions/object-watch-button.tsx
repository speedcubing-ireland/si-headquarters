import { Button } from "@/components/ui/button"
import { api } from "@/convex/_generated/api"
import type { Doc } from "@/convex/_generated/dataModel"
import { useMutation } from "convex/react"
import { BellIcon } from "lucide-react"

type WatchableObject = Doc<"subscriptions">["object"]

export function ObjectWatchButton({
  object,
  isWatching,
}: {
  object: WatchableObject
  isWatching: boolean
}) {
  const setSubscription = useMutation(api.subscriptions.index.setSubscription)

  return (
    <Button
      size="lg"
      variant={isWatching ? "ghost" : "outline"}
      onClick={() => {
        void setSubscription({
          object,
          subscribe: !isWatching,
        })
      }}
    >
      <BellIcon />
      {isWatching ? "Subscribed" : "Watch"}
    </Button>
  )
}
