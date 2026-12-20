import { Alert, AlertDescription } from "@/components/ui/alert"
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
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  IntegrationStatusBadge,
  type IntegrationStatusBadgeVariant,
} from "@/features/integrations/integration-status-badge"
import type { TaskIntegrationStatus } from "@/convex/integrations/taskIntegrations/validators"
import { cn } from "@/lib/utils"
import { TrashIcon } from "lucide-react"
import type { ReactNode } from "react"

export function IntegrationCardRoot({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return <Card className={cn("col-span-full", className)}>{children}</Card>
}

export function IntegrationCardHeader({
  icon,
  title,
  status,
  statusLabel,
  statusVariant,
  children,
}: {
  icon: ReactNode
  title: string
  status?: TaskIntegrationStatus
  statusLabel?: string
  statusVariant?: IntegrationStatusBadgeVariant
  children?: ReactNode
}) {
  return (
    <CardHeader>
      <CardTitle className="flex items-center gap-2">
        {icon}
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {status !== undefined ? (
          <IntegrationStatusBadge
            status={status}
            label={statusLabel}
            variant={statusVariant}
          />
        ) : null}
        {children}
      </CardTitle>
    </CardHeader>
  )
}

export function IntegrationCardDeleteButton({
  disabled,
  onDelete,
}: {
  disabled?: boolean
  onDelete: () => void
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="outline" size="icon" disabled={disabled}>
          <TrashIcon className="size-4 text-destructive" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>Remove integration?</AlertDialogTitle>
          <AlertDialogDescription>
            This detaches it from this task and clears its saved output.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onDelete}>
            Remove
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function IntegrationCardBody({ children }: { children: ReactNode }) {
  return <CardContent>{children}</CardContent>
}

export function IntegrationCardAlert({ children }: { children: ReactNode }) {
  return (
    <CardContent>
      <Alert>{children}</Alert>
    </CardContent>
  )
}

export function IntegrationCardAlertDescription({
  children,
}: {
  children: ReactNode
}) {
  return <AlertDescription>{children}</AlertDescription>
}

export function IntegrationCardActions({ children }: { children: ReactNode }) {
  return <CardFooter className="flex flex-wrap gap-2">{children}</CardFooter>
}
