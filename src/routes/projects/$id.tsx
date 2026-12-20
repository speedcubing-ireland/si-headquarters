import { ProjectPage } from "@/features/projects/project-page"
import { requireProjectId } from "@/lib/convex-ids"
import { createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/projects/$id")({
  component: ProjectDetailRoute,
  validateSearch: (search): { workbenchTask?: string } => ({
    workbenchTask:
      typeof search.workbenchTask === "string" &&
      /^[a-z0-9]{32}$/.test(search.workbenchTask)
        ? search.workbenchTask
        : undefined,
  }),
})

function ProjectDetailRoute() {
  const { id: projectIdParam } = Route.useParams()
  return <ProjectPage projectId={requireProjectId(projectIdParam)} />
}
