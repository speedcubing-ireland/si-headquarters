import { MinusIcon, PlusIcon } from "lucide-react"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { ButtonGroup } from "@/components/ui/button-group"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

const MAX_FALLBACK_PAGE = 200

export function PageStepper({
  value,
  max,
  disabled = false,
  size = "sm",
  ariaLabel,
  onCommit,
}: {
  value: number
  max: number | null
  disabled?: boolean
  size?: "xs" | "sm"
  ariaLabel: string
  onCommit: (page: number) => void
}) {
  const upperBound = max ?? MAX_FALLBACK_PAGE
  const [draft, setDraft] = useState(String(value))

  useEffect(() => {
    setDraft(String(value))
  }, [value])

  function clamp(next: number) {
    return Math.max(1, Math.min(upperBound, Math.round(next) || 1))
  }

  function commitValue(raw: string) {
    const parsed = Number.parseInt(raw, 10)
    const next = clamp(Number.isFinite(parsed) ? parsed : value)
    setDraft(String(next))
    onCommit(next)
  }

  const buttonSize = size === "xs" ? "icon-xs" : "icon-sm"

  return (
    <ButtonGroup aria-label={ariaLabel}>
      <Button
        type="button"
        variant="outline"
        size={buttonSize}
        aria-label="Previous page"
        disabled={value <= 1 || disabled}
        onClick={() => {
          const next = clamp(value - 1)
          setDraft(String(next))
          onCommit(next)
        }}
      >
        <MinusIcon />
      </Button>
      <Input
        type="number"
        inputMode="numeric"
        min={1}
        max={upperBound}
        value={draft}
        disabled={disabled}
        aria-label={`${ariaLabel} number`}
        className={cn(
          "min-w-0 [appearance:textfield] px-1 text-center text-xs tabular-nums [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
          size === "xs" ? "h-6 w-10" : "h-7 w-11"
        )}
        onChange={(event) => {
          setDraft(event.target.value)
        }}
        onBlur={() => {
          commitValue(draft)
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault()
            commitValue(draft)
          }
        }}
      />
      <Button
        type="button"
        variant="outline"
        size={buttonSize}
        aria-label="Next page"
        disabled={(max !== null && value >= max) || disabled}
        onClick={() => {
          const next = clamp(value + 1)
          setDraft(String(next))
          onCommit(next)
        }}
      >
        <PlusIcon />
      </Button>
    </ButtonGroup>
  )
}
