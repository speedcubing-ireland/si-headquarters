import { useQuery } from "convex/react"
import type { ReactNode } from "react"
import { api } from "@/convex/_generated/api"
import {
  SessionContext,
  useCan,
  type Action,
  type Subject,
} from "@/features/auth/ability"

export type { Action, Subject }

export function AbilityProvider({ children }: { children: ReactNode }) {
  const session = useQuery(api.users.queries.currentSession)
  return <SessionContext value={session}>{children}</SessionContext>
}

export function Can({
  I,
  a,
  children,
}: {
  I: Action
  a: Subject
  children: ReactNode
}) {
  return useCan(I, a).allowed ? children : null
}
