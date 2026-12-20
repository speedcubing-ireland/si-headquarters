import { lazy, Suspense, useState } from "react"
import { AwardIcon, PanelsTopLeftIcon, UnlinkIcon } from "lucide-react"
import { useMutation } from "convex/react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { api } from "@/convex/_generated/api"
import {
  WORKBENCH_IDS,
  type WorkbenchId,
} from "@/convex/workbenches/validators"
import type { ProjectPageData } from "@/features/shared/page-data"
import type { Id } from "@/convex/_generated/dataModel"

const CertificateTaskWorkbenchLink = lazy(() =>
  import("./certificates/planned-batches").then(({ TaskWorkbenchLink }) => ({
    default: TaskWorkbenchLink,
  }))
)

export function TaskWorkbenchLinks({
  projectId,
  taskId,
}: {
  projectId: Id<"projects">
  taskId: Id<"tasks">
}) {
  return (
    <Suspense fallback={null}>
      <CertificateTaskWorkbenchLink projectId={projectId} taskId={taskId} />
    </Suspense>
  )
}

const registry = {
  certificates: {
    title: "Certificates",
    icon: AwardIcon,
    description:
      "Prepare designs, review artwork and group print orders across competitions.",
    Component: lazy(() => import("./certificates/workbench")),
  },
} satisfies Record<
  WorkbenchId,
  {
    title: string
    description: string
    icon: typeof AwardIcon
    Component: React.ComponentType<{
      project: ProjectPageData
      actions: React.ReactNode
    }>
  }
>

export function AddWorkbench({ project }: { project: ProjectPageData }) {
  const setAttached = useMutation(api.workbenches.mutations.setAttached)
  const [pending, setPending] = useState(false)
  const available = WORKBENCH_IDS.filter(
    (id) => !project.workbenches.includes(id)
  )
  if (!available.length) return null
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="lg" disabled={pending}>
          <PanelsTopLeftIcon />
          Add workbench
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-1">
        {available.map((id) => {
          const { icon: Icon, title, description } = registry[id]
          return (
            <Button
              key={id}
              type="button"
              variant="ghost"
              disabled={pending}
              className="h-auto w-full items-start justify-start gap-3 p-3 text-left whitespace-normal"
              onClick={() => {
                setPending(true)
                void setAttached({ projectId: project._id, id, attached: true })
                  .catch(() =>
                    toast.error("Couldn’t add the workbench. Try again.")
                  )
                  .finally(() => {
                    setPending(false)
                  })
              }}
            >
              <Icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
              <span className="grid gap-1 text-sm font-medium">
                {title}
                <span className="text-xs font-normal text-muted-foreground">
                  {description}
                </span>
              </span>
            </Button>
          )
        })}
      </PopoverContent>
    </Popover>
  )
}

function RemoveWorkbench({
  project,
  id,
}: {
  project: ProjectPageData
  id: WorkbenchId
}) {
  const setAttached = useMutation(api.workbenches.mutations.setAttached)
  const title = registry[id].title
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Remove ${title} workbench`}
          title="Remove workbench"
        >
          <UnlinkIcon />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {title} from this project?</AlertDialogTitle>
          <AlertDialogDescription>
            Tasks and their records will stay in place. You can add this
            workbench again at any time.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              void setAttached({
                projectId: project._id,
                id,
                attached: false,
              }).catch(() =>
                toast.error("Couldn’t remove the workbench. Try again.")
              )
            }}
          >
            Remove workbench
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function ProjectWorkbenches({ project }: { project: ProjectPageData }) {
  return project.workbenches.map((id) => {
    const { Component } = registry[id]
    return (
      <Suspense
        key={`${project._id}:${id}`}
        fallback={
          <p className="col-span-full text-sm text-muted-foreground">
            Loading workbench…
          </p>
        }
      >
        <Component
          project={project}
          actions={
            project.canUpdate ? (
              <RemoveWorkbench project={project} id={id} />
            ) : null
          }
        />
      </Suspense>
    )
  })
}
