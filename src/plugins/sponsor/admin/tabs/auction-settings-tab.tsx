import { useId, useState, type SubmitEvent } from "react"
import { toast } from "sonner"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Field, FieldLabel, FieldGroup } from "@/components/ui/field"
import {
  InputGroup,
  InputGroupInput,
  InputGroupAddon,
} from "@/components/ui/input-group"
import { SponsorInlineLoading } from "../../components/sponsor-ui"
import { Button } from "@/components/ui/button"
import {
  useAuctionSettings,
  useAuctionSettingsMutations,
} from "@/plugins/sponsor/hooks/use-sponsorship"

export function AuctionSettingsTab() {
  const { settings, isLoading } = useAuctionSettings()
  const { updateAuctionSettings } = useAuctionSettingsMutations()

  const [startDelayHours, setStartDelayHours] = useState<string>()
  const [durationHours, setDurationHours] = useState<string>()
  const [isSaving, setIsSaving] = useState(false)

  if (isLoading || !settings) return <SponsorInlineLoading />
  const effectiveStartDelay =
    startDelayHours ?? String(settings.startDelayHours)
  const effectiveDuration = durationHours ?? String(settings.durationHours)
  const isDirty =
    Number(effectiveStartDelay) !== settings.startDelayHours ||
    Number(effectiveDuration) !== settings.durationHours

  const onSave = async (event: SubmitEvent) => {
    event.preventDefault()
    const parsedDelay = Number(effectiveStartDelay)
    const parsedDuration = Number(effectiveDuration)
    if (!Number.isInteger(parsedDelay) || parsedDelay < 1) {
      toast.error("Start delay must be a positive whole number of hours.")
      return
    }
    if (!Number.isInteger(parsedDuration) || parsedDuration < 1) {
      toast.error("Duration must be a positive whole number of hours.")
      return
    }
    setIsSaving(true)
    try {
      await updateAuctionSettings({
        startDelayHours: parsedDelay,
        durationHours: parsedDuration,
      })
      toast.success("Auction settings saved.")
      setStartDelayHours(undefined)
      setDurationHours(undefined)
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save settings."
      toast.error(message)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle>Auction defaults</CardTitle>
        <CardDescription>
          New auctions start with these timings. You can adjust them for each
          auction.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={(event) => void onSave(event)}>
          <FieldGroup>
            <div className="grid gap-4 @lg/main:grid-cols-2">
              <HoursField
                label="Time until bidding opens"
                value={effectiveStartDelay}
                onChange={setStartDelayHours}
              />
              <HoursField
                label="Bidding duration"
                value={effectiveDuration}
                onChange={setDurationHours}
              />
            </div>
            <Button
              className="self-start"
              type="submit"
              disabled={isSaving || !isDirty}
            >
              {isSaving ? "Saving…" : "Save defaults"}
            </Button>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}

function HoursField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  const id = useId()
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <InputGroup>
        <InputGroupInput
          id={id}
          type="number"
          min="1"
          step="1"
          value={value}
          onChange={(event) => {
            onChange(event.target.value)
          }}
          required
        />
        <InputGroupAddon align="inline-end">
          {value === "1" ? "hour" : "hours"}
        </InputGroupAddon>
      </InputGroup>
    </Field>
  )
}
