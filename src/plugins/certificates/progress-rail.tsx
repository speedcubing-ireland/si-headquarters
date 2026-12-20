import { AlertCircleIcon, CheckIcon, Clock3Icon, MinusIcon } from "lucide-react"
import { Fragment } from "react"
import { cn } from "@/lib/utils"
import {
  approvalStage,
  designStage,
  orderStage,
  type Details,
  type StageState,
  type StageTone,
} from "./board"

const nodeStyles: Record<StageTone, string> = {
  done: "border-emerald-500 bg-emerald-500 text-white",
  active:
    "border-amber-500/80 bg-amber-500/15 text-amber-600 dark:text-amber-400",
  idle: "border-muted-foreground/35 bg-transparent",
  alert: "border-destructive bg-destructive/15 text-destructive",
  muted: "border-border bg-muted/60 text-muted-foreground/70",
}

const textStyles: Record<StageTone, string> = {
  done: "text-emerald-700 dark:text-emerald-400",
  active: "text-amber-700 dark:text-amber-400",
  idle: "text-muted-foreground/80",
  alert: "text-destructive",
  muted: "text-muted-foreground/65",
}

const pillToneStyles: Record<StageTone, string> = {
  done: "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  active:
    "border-amber-500/30 bg-amber-500/12 text-amber-700 dark:text-amber-300",
  idle: "border-border/80 bg-background/85 text-muted-foreground",
  alert: "border-destructive/30 bg-destructive/12 text-destructive",
  muted: "border-border/70 bg-muted/80 text-muted-foreground",
}

function NodeGlyph({
  tone,
  compact = false,
}: {
  tone: StageTone
  compact?: boolean
}) {
  const size = compact ? "size-2" : "size-2.5"
  switch (tone) {
    case "done":
      return <CheckIcon className={cn(size, "stroke-[3]")} />
    case "active":
      return <span className="size-1.5 rounded-full bg-current" />
    case "alert":
      return <span className="size-1.5 rounded-full bg-current" />
    case "muted":
      return <MinusIcon className={cn(size, "stroke-[2.5]")} />
    case "idle":
      return null
  }
}

function PillIcon({ tone }: { tone: StageTone }) {
  switch (tone) {
    case "done":
      return <CheckIcon className="size-2.5 stroke-[3]" />
    case "active":
      return <Clock3Icon className="size-2.5 stroke-[2.5]" />
    case "alert":
      return <AlertCircleIcon className="size-2.5 stroke-[2.5]" />
    case "muted":
      return <MinusIcon className="size-2.5 stroke-[2.5]" />
    case "idle":
      return <span className="size-1.5 rounded-full bg-muted-foreground/50" />
  }
}

export function StatusPill({
  state,
  className,
}: {
  state: StageState
  className?: string
}) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center gap-1 rounded-full border px-2 text-[11px] leading-none font-medium whitespace-nowrap backdrop-blur-sm",
        pillToneStyles[state.tone],
        className
      )}
    >
      <PillIcon tone={state.tone} />
      {state.label}
    </span>
  )
}

export function ProgressRail({
  details,
  compact = false,
}: {
  details: Details
  compact?: boolean
}) {
  const steps = [
    { key: "Design", ...designStage(details) },
    { key: "Approval", ...approvalStage(details) },
    { key: "Order", ...orderStage(details) },
  ]

  if (compact) {
    return (
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        {steps.map((step) => (
          <span
            key={step.key}
            className="flex min-w-0 items-center gap-1"
            title={`${step.key}: ${step.label}`}
          >
            <span
              className={cn(
                "grid size-3 shrink-0 place-items-center rounded-full border",
                nodeStyles[step.tone]
              )}
            >
              <NodeGlyph tone={step.tone} compact />
            </span>
            <span className="sr-only">{step.key}:</span>
            <span
              className={cn(
                "truncate text-xs font-medium",
                textStyles[step.tone]
              )}
            >
              {step.label}
            </span>
          </span>
        ))}
      </div>
    )
  }

  return (
    <div className="grid gap-1.5">
      {/* Edge-to-edge node track */}
      <div className="flex items-center">
        {steps.map((step, index) => {
          const connectorDone =
            index < steps.length - 1 &&
            (step.tone === "done" ||
              (step.tone === "muted" && steps[index + 1].tone === "done"))
          return (
            <Fragment key={step.key}>
              <span
                className={cn(
                  "grid size-3.5 shrink-0 place-items-center rounded-full border-[1.5px] transition-colors",
                  nodeStyles[step.tone]
                )}
              >
                <NodeGlyph tone={step.tone} />
              </span>
              {index < steps.length - 1 ? (
                <span
                  aria-hidden
                  className={cn(
                    "mx-1.5 h-px flex-1 rounded-full transition-colors",
                    connectorDone ? "bg-emerald-500/60" : "bg-border"
                  )}
                />
              ) : null}
            </Fragment>
          )
        })}
      </div>
      {/* Aligned step labels */}
      <div className="grid grid-cols-3 gap-1">
        {steps.map((step, index) => (
          <div
            key={step.key}
            className={cn(
              "grid leading-tight",
              index === 1 && "text-center",
              index === 2 && "text-right"
            )}
          >
            <span className="text-[10px] font-medium tracking-[0.06em] text-muted-foreground/70 uppercase">
              {step.key}
            </span>
            <span
              className={cn(
                "truncate text-xs font-medium",
                textStyles[step.tone]
              )}
            >
              {step.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
