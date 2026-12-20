import { createContext, use } from "react"
import {
  can,
  type Action,
  type Permission,
  type Subject,
} from "@/convex/permissions/shared"

import type { FunctionReturnType } from "convex/server"
import type { api } from "@/convex/_generated/api"

export { can }
export type { Action, Permission, Subject }

type Session = FunctionReturnType<typeof api.users.queries.currentSession>
export const SessionContext = createContext<Session | undefined>(undefined)

export function useCurrentSession() {
  return use(SessionContext)
}

export function useCan(action: Action, subject: Subject) {
  const session = useCurrentSession()
  return {
    allowed: session != null && can(session.permissions, action, subject),
    isLoading: session === undefined,
  }
}
