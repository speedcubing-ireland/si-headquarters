import type { ProjectPageData } from "@/features/shared/page-data"
import { Badge } from "@/components/ui/badge"
import { api } from "@/convex/_generated/api"
import {
  PhaseProgressTracker,
  type PhaseProgressData,
} from "@/features/phases/phase-progress-tracker"
import {
  ProjectWorkflowButton,
  type InstalledWorkflows,
} from "@/features/projects/components/workflows-card"
import { PROJECT_STATUS_LABELS } from "@/features/projects/project-status"
import { ObjectDetailsCard } from "@/features/shared/object-details-card"
import { useMutation } from "convex/react"

export function ProjectDetailsCard({
  project,
  progress,
  workflows,
}: {
  workflows: InstalledWorkflows | undefined
  progress: PhaseProgressData | undefined
  project: ProjectPageData
}) {
  const projectId = project._id
  const updateDetails = useMutation(api.projects.mutations.setDetails)

  return (
    <ObjectDetailsCard
      name={project.name}
      description={project.description}
      metadata={
        <Badge variant="outline">{PROJECT_STATUS_LABELS[project.status]}</Badge>
      }
      phaseProgress={<PhaseProgressTracker data={progress} />}
      editDialog={
        project.canUpdate
          ? {
              descriptionId: "project-description",
              descriptionPlaceholder: "Add the project description...",
              initialValue: project,
              nameId: "project-name",
              title: "Edit project details",
              triggerLabel: "Edit project details",
              onSubmit: (value) => {
                void updateDetails({ id: projectId, ...value })
              },
            }
          : undefined
      }
      isWatching={project.isWatching}
      watchObject={{ type: "projects", id: projectId }}
      footer={
        project.canUpdate ? (
          <ProjectWorkflowButton installed={workflows} projectId={projectId} />
        ) : null
      }
    />
  )
}
