import { useObjectActivity } from "@/features/shared/object-activity"
import { Page, PAGE_CONTENT_PADDING_SCROLL } from "@/components/layout/page"
import { ProjectDetailsCard } from "@/features/projects/components/details-card"
import { ProjectPeopleCard } from "@/features/projects/components/people-card"
import { ProjectPropertiesCard } from "@/features/projects/components/properties-card"
import { ProjectWorkflowsCard } from "@/features/projects/components/workflows-card"
import { useChildQuery } from "@/hooks/convex/use-child-query"
import { ObjectPageGrid } from "@/features/shared/object-page-grid"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { useQuery } from "convex/react"

export function ProjectPage({ projectId }: { projectId: Id<"projects"> }) {
  const project = useQuery(api.projects.queries.getPageRoot, { id: projectId })

  const target = { type: "projects", id: projectId } as const
  const workflows = useChildQuery(
    api.projectWorkflows.queries.listForProject,
    { projectId },
    project
  )
  const activity = useObjectActivity(target, project)

  return (
    <Page.Shell
      title={project?.name ?? "Project"}
      contentClassName={PAGE_CONTENT_PADDING_SCROLL}
    >
      <Page.EntityState
        value={project}
        loadingMessage="Loading project…"
        emptyMessage="Project not found."
      >
        {(project) => (
          <ObjectPageGrid>
            <ProjectDetailsCard
              workflows={workflows}
              progress={activity.progress}
              project={project}
            />
            <ProjectPropertiesCard project={project} />
            <ProjectPeopleCard project={project} />
            <ProjectWorkflowsCard
              canUpdate={project.canUpdate}
              installed={workflows}
            />
            {activity.cards}
          </ObjectPageGrid>
        )}
      </Page.EntityState>
    </Page.Shell>
  )
}
