import type { FunctionReturnType } from "convex/server"
import type { api } from "@/convex/_generated/api"

export type CompetitionPageData = NonNullable<
  FunctionReturnType<typeof api.competitions.queries.getPageRoot>
>
export type ProjectPageData = NonNullable<
  FunctionReturnType<typeof api.projects.queries.getPageRoot>
>
export type TaskPageData = FunctionReturnType<
  typeof api.tasks.queries.getPageRoot
>
