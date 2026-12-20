import { Page, PAGE_CONTENT_PADDING_SCROLL } from "@/components/layout/page"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useAccessibleTeam } from "@/features/teams/use-accessible-team"
import { Can } from "@/features/auth"
import { CreateProjectDialog } from "@/features/projects/create/create-project-dialog"
import { ProjectCard } from "@/features/projects/components/project-card"
import {
  isProjectStatusTab,
  PROJECT_STATUS_LABELS,
  PROJECT_STATUS_TABS,
} from "@/features/projects/project-status"
import { api } from "@/convex/_generated/api"
import type { Doc, Id } from "@/convex/_generated/dataModel"
import type { ProjectStatus } from "@/convex/projects/statuses"
import { useQuery } from "convex-helpers/react/cache"
import { useMemo, useState } from "react"

type ProjectScope = Doc<"projects">["scope"]
type ProjectStatusTab = ProjectStatus | "all"

function ProjectCardsPage({
  emptyNoun,
  loadingMessage,
  scope,
  title,
}: {
  emptyNoun: string
  loadingMessage: string
  scope: ProjectScope
  title: string
}) {
  const [statusTab, setStatusTab] = useState<ProjectStatusTab>("all")
  const projects = useQuery(api.projects.queries.listCards, { scope })

  const statusCounts = useMemo(() => {
    if (projects === undefined) return undefined

    const counts: Record<ProjectStatusTab, number> = {
      all: 0,
      planning: 0,
      active: 0,
      paused: 0,
      complete: 0,
      cancelled: 0,
    }

    counts.all = projects.length
    for (const project of projects) {
      counts[project.status] += 1
    }

    return counts
  }, [projects])

  const filteredProjects = useMemo(() => {
    if (projects === undefined) return undefined
    if (statusTab === "all") return projects
    return projects.filter((project) => project.status === statusTab)
  }, [projects, statusTab])

  return (
    <Page.Root>
      <Page.Header>
        <Page.Title>{title}</Page.Title>
        <Page.Actions>
          {scope.type === "global" ? (
            <Can I="create" a="Project">
              <CreateProjectDialog scope={scope} />
            </Can>
          ) : (
            <CreateProjectDialog scope={scope} />
          )}
        </Page.Actions>
      </Page.Header>
      <Page.Content
        className={`${PAGE_CONTENT_PADDING_SCROLL} flex flex-col gap-4 @lg/main:gap-6`}
      >
        <Tabs
          value={statusTab}
          onValueChange={(value: string) => {
            if (isProjectStatusTab(value)) {
              setStatusTab(value)
            }
          }}
        >
          <TabsList>
            {PROJECT_STATUS_TABS.map((tab) => (
              <TabsTrigger key={tab} value={tab} className="gap-1.5">
                {tab === "all" ? "All" : PROJECT_STATUS_LABELS[tab]}
                {statusCounts !== undefined ? (
                  <span className="text-muted-foreground tabular-nums">
                    {statusCounts[tab]}
                  </span>
                ) : null}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        {filteredProjects === undefined ? (
          <Page.Status variant="loading" message={loadingMessage} />
        ) : filteredProjects.length === 0 ? (
          <Page.Status
            variant="empty"
            message={
              statusTab === "all"
                ? `No ${emptyNoun} yet.`
                : `No ${PROJECT_STATUS_LABELS[statusTab].toLowerCase()} ${emptyNoun}.`
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 @md/main:grid-cols-2 @xl/main:grid-cols-3">
            {filteredProjects.map((project) => (
              <ProjectCard key={project._id} project={project} />
            ))}
          </div>
        )}
      </Page.Content>
    </Page.Root>
  )
}

export function ProjectsPage() {
  return (
    <ProjectCardsPage
      emptyNoun="projects"
      loadingMessage="Loading projects..."
      scope={{ type: "global" }}
      title="Projects"
    />
  )
}

export function TeamProjectsPage({ teamId }: { teamId: Id<"teams"> }) {
  const team = useAccessibleTeam(teamId)

  if (team === undefined) {
    return <Page.Status variant="loading" message="Loading team projects…" />
  }

  if (team === null) {
    return (
      <Page.Status
        variant="denied"
        message="You do not have access to this team's projects."
      />
    )
  }

  return (
    <ProjectCardsPage
      emptyNoun="team projects"
      loadingMessage="Loading team projects..."
      scope={{ type: "teams", id: teamId }}
      title={`${team.name} projects`}
    />
  )
}
